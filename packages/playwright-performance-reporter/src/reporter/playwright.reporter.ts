import {
  EventEmitter,
} from 'node:events';
import {
  type FullConfig,
  type FullResult,
  type Reporter,
  type Suite,
} from '@playwright/test/reporter';
import {
  type SupportedBrowsers,
  type Hooks,
  type HookOrder,
  HookOrderToMetricOrder,
  HookOrderToMeasurementOrder,
  HookOrderToMeasurementOffsetOrder,
  testCaseParent,
  type ResultAccumulator,
  type PresenterWriter,
  defaultDebuggingPort,
  type BudgetSample,
  type AppliedConditions,
  type BudgetEvaluation,
  type BudgetRule,
  type BudgetRuleResolution,
  type RunMetadata,
  evaluateBudgetRules,
  isRelativeBudgetRule,
  unthrottledDescription,
  validateBudgetRules,
  Logger,
  collectRunMetadata,
} from '@test-metrics/core';
import {
  type Options,
  type BrowserClient,
  type BrowserMetricObserver,
  type ProjectSettings,
  MetricsEngine,
} from '@test-metrics/metrics-engine';
import {
  nativePresenters,
} from '@test-metrics/presenters';
import {
  measurementsAttachmentName,
} from '../types/attachments.consts';
import {
  type ReportedTestCase,
  type ReportedTestResult,
  type ReportedTestStep,
} from '../types/reporter.interfaces';
import {
  buildTestCaseIdentifier,
  buildTestPerformance,
  buildTestStepIdentifier,
  createStepFilter,
  logBudgetEvaluation,
  sampledChunkOf,
  resolveBrowserConditions,
  configuredDebuggingPortOf,
  withDebuggingPortArgument,
  enqueueHook,
  closePresenters,
  deleteFromPresenters,
  notifyBudgetEvaluation,
  parseWorkerMeasurements,
  budgetSamplesOf,
  resolutionsFor,
  scorePages,
} from '../helpers';
import {
  type WorkerContext,
} from './reporter.interfaces';

/**
 * Playwright reporter that measures the configured metrics on every test and step and hands the chunks to the presenters
 */
export class PerformanceReporter implements Reporter {
  /**
   * Maps unique playwright test ids to the computed name
   */
  private readonly idToNameMapping = new Map<string, string>();

  /**
   * Maps unique playwright test ids to the name of the test
   */
  private readonly testNames = new Map<string, string>();

  /*
   * Metrics engine to retrieve metrics from the browser of the first worker
   */
  private readonly metricsEngine: MetricsEngine;

  /**
   * Browser connection and active test or step per worker.
   * Without `debuggingPort.perWorker`, every test uses the context of the first worker.
   */
  private readonly workers = new Map<number, WorkerContext>();

  /**
   * Maps unique playwright test ids to the context of the worker that runs the test
   */
  private readonly caseToWorker = new Map<string, WorkerContext>();

  /**
   * Writers to stream data to different outputs
   */
  private readonly presenters: PresenterWriter[];

  /**
   * Reference to the unsubscribe function for a hook and test id
   */
  private readonly samplingRunner = new Map<Hooks, Map<string, () => void>>([
    ['onTest', new Map()],
    ['onTestStep', new Map()],
  ]);

  /**
   * Final metrics of tests and steps, used to evaluate budgets
   */
  private readonly budgetStore: BudgetSample[] = [];

  /**
   * Validated throttling conditions per browser
   */
  private readonly conditions: Partial<Record<SupportedBrowsers, AppliedConditions>>;

  /**
   * Conditions of the first test that recorded them, which relative budgets select their baseline for
   */
  private runCondition: string | undefined;

  /**
   * Whether a step is measured
   */
  private readonly isMeasuredStep: (step: ReportedTestStep) => boolean;

  /**
   * Information about the run, written to every test
   */
  private readonly metadata: RunMetadata;

  constructor(private readonly options: Options) {
    if (options.maxListeners !== undefined) {
      EventEmitter.setMaxListeners(options.maxListeners);
    }

    if (options.budgets) {
      validateBudgetRules(options.budgets.rules);
    }

    const {conditions, ignored} = resolveBrowserConditions(options.browsers);
    this.conditions = conditions;
    for (const browser of ignored) {
      Logger.warning(`Conditions are only supported for chromium and are ignored for ${browser}`);
    }

    this.isMeasuredStep = createStepFilter(options.steps);
    const ignoredStepCategories = options.steps?.categories?.filter(category => category !== 'test.step') ?? [];
    if (options.mode === 'fixture' && ignoredStepCategories.length > 0) {
      Logger.warning(`The fixture mode only measures test.step(), the step categories ${ignoredStepCategories.join(', ')} are ignored`);
    }

    this.metadata = collectRunMetadata(options.metadata);
    this.metricsEngine = new MetricsEngine();
    this.presenters = options.presenters && options.presenters.length > 0
      ? options.presenters
      : [
        new nativePresenters.jsonChunkPresenter({
          outputDir: './',
          outputFile: `performance-report-${Date.now()}.json`,
        }),
      ];
  }

  public onBegin(_config: FullConfig, _suite: Suite): void {}

  /**
   * Measure with an already connected browser client instead of connecting via the debugging port.
   * Used inside the worker by the fixture mode.
   *
   * @internal
   * @param client connected browser client
   */
  public useBrowserClient(client: BrowserClient): void {
    this.metricsEngine.useBrowser(client);
  }

  public async onEnd(result: FullResult): Promise<{status: FullResult['status']}> {
    // Playwright doesn't await the other hooks, so the last test can still be measured
    await Promise.all([...this.workers.values()].map(async worker => worker.hookQueue));

    // Enforce budgets before closing presenters, so a failing presenter can't skip it
    const evaluation = await this.enforceBudgets(result);
    if (evaluation) {
      await notifyBudgetEvaluation(this.presenters, evaluation);
    }

    let closeStatus: boolean;

    try {
      closeStatus = await closePresenters(this.presenters);
    } catch {
      closeStatus = false;
    }

    if (!closeStatus) {
      Logger.error('Error writing report');
      return {status: result.status};
    }

    if (result.status !== 'passed' && this.options.deleteOnFailure) {
      await deleteFromPresenters(this.presenters);
      Logger.info('Test failed and file deleted');
    } else {
      Logger.info('Successfully closed presenters');
    }

    return {status: result.status};
  }

  public async onTestBegin(test: ReportedTestCase, result: ReportedTestResult): Promise<void> {
    return enqueueHook(this.getWorker(result), 'testBegin', async () => this.handleTestBegin(test, result));
  }

  public async onTestEnd(test: ReportedTestCase, result: ReportedTestResult): Promise<void> {
    return enqueueHook(this.getWorker(result), 'testEnd', async () => this.handleTestEnd(test, result));
  }

  public async onStepBegin(test: ReportedTestCase, result: ReportedTestResult, step: ReportedTestStep): Promise<void> {
    return enqueueHook(this.getWorker(result), 'stepBegin', async () => this.handleStepBegin(test, result, step));
  }

  public async onStepEnd(test: ReportedTestCase, result: ReportedTestResult, step: ReportedTestStep): Promise<void> {
    return enqueueHook(this.getWorker(result), 'stepEnd', async () => this.handleStepEnd(test, result, step));
  }

  /**
   * Measure at onTestBegin
   */
  private async handleTestBegin(test: ReportedTestCase, result: ReportedTestResult) {
    if (this.options.mode === 'fixture') {
      // Measured inside the worker
      return;
    }

    const worker = this.getWorker(result);
    const browserDetails = test.parent.project()?.use;
    if (browserDetails?.defaultBrowserType) {
      try {
        await worker.metricsEngine.setupBrowser(browserDetails.defaultBrowserType, this.withDebuggingPort(browserDetails, result), this.conditions[browserDetails.defaultBrowserType]);
      } catch (error) {
        Logger.warning(`Failed to connect to ${browserDetails.defaultBrowserType}`, String(error));
      }
    }

    const browserName = worker.metricsEngine.getBrowser();
    if (!browserName) {
      // Browser not stable
      return;
    }

    const {id, name} = buildTestCaseIdentifier(test);
    if (id === '') {
      // Root of test suite
      return;
    }

    this.caseToWorker.set(id, worker);
    Object.assign(worker, {latestCaseId: id, latestStepId: testCaseParent, latestName: name});
    this.testNames.set(id, name);
    const results = this.createTestPerformance(id, testCaseParent, name);
    const testPerformance = results[id]?.[testCaseParent];
    if (testPerformance !== undefined) {
      const conditions = this.conditions[browserName];
      Object.assign(testPerformance, {execution: {repeatEachIndex: test.repeatEachIndex, retry: result.retry}, metadata: this.metadata}, conditions ? {conditions} : {});
    }

    await this.executeMetrics(results, id, testCaseParent, 'onTest', 'onStart', browserName);
    await this.writeToPresenters(results);

    const samplingResults = this.createTestPerformance(id, testCaseParent, name);
    await this.executeMetrics(samplingResults, id, testCaseParent, 'onTest', 'onSampling', browserName);
  }

  /**
   * Measure at onTestEnd
   */
  private async handleTestEnd(test: ReportedTestCase, result: ReportedTestResult) {
    if (this.options.mode === 'fixture') {
      // Groups the repeats of the test for aggregated budgets, as in port mode
      const {id, name} = buildTestCaseIdentifier(test);
      this.testNames.set(id, name);
      await this.readWorkerMeasurements(result);
      return;
    }

    const worker = this.getWorker(result);
    const browserName = worker.metricsEngine.getBrowser();
    if (!browserName) {
      // Browser not stable
      return;
    }

    const {id, name} = buildTestCaseIdentifier(test);
    if (id === '') {
      // Root of test suite
      return;
    }

    this.destroySamplingRunner(id, testCaseParent, 'onTest');
    const results = this.createTestPerformance(id, testCaseParent, name);
    await this.executeMetrics(results, id, testCaseParent, 'onTest', 'onStop', browserName);
    this.captureFinalMetrics(results);
    worker.metricsEngine.destroy();
    this.caseToWorker.delete(id);
    await this.writeToPresenters(results);
  }

  /**
   * Measure at onStepBegin
   */
  private async handleStepBegin(test: ReportedTestCase, result: ReportedTestResult, step: ReportedTestStep) {
    const measured = this.measuredStepOf(test, result, step);
    if (!measured) {
      return;
    }

    const {browserName, caseIdentifier, stepIdentifier} = measured;
    const worker = this.getWorker(result);
    Object.assign(worker, {latestCaseId: caseIdentifier.id, latestStepId: stepIdentifier.id, latestName: stepIdentifier.name});

    const results = this.createTestPerformance(caseIdentifier.id, stepIdentifier.id, stepIdentifier.name);
    await this.executeMetrics(results, caseIdentifier.id, stepIdentifier.id, 'onTestStep', 'onStart', browserName);
    await this.writeToPresenters(results);

    const samplingResults = this.createTestPerformance(caseIdentifier.id, stepIdentifier.id, stepIdentifier.name);
    await this.executeMetrics(samplingResults, caseIdentifier.id, stepIdentifier.id, 'onTestStep', 'onSampling', browserName);
  }

  /**
   * Measure at onStepEnd
   */
  private async handleStepEnd(test: ReportedTestCase, result: ReportedTestResult, step: ReportedTestStep) {
    const measured = this.measuredStepOf(test, result, step);
    if (!measured) {
      return;
    }

    const {browserName, caseIdentifier, stepIdentifier} = measured;
    this.destroySamplingRunner(caseIdentifier.id, stepIdentifier.id, 'onTestStep');
    const results = this.createTestPerformance(caseIdentifier.id, stepIdentifier.id, stepIdentifier.name);
    await this.executeMetrics(results, caseIdentifier.id, stepIdentifier.id, 'onTestStep', 'onStop', browserName);
    this.captureFinalMetrics(results);
    await this.writeToPresenters(results);
  }

  /**
   * Browser and identifiers of a step the port mode measures
   *
   * @param test Playwright test the step belongs to
   * @param result result of the test, which contains the parallel index of the worker
   * @param step Playwright step that begins or ends
   * @returns undefined if the step is not measured: in the fixture mode, without a stable browser, when the step is not selected or the root of the suite
   */
  private measuredStepOf(test: ReportedTestCase, result: ReportedTestResult, step: ReportedTestStep) {
    const browserName = this.getWorker(result).metricsEngine.getBrowser();
    if (this.options.mode === 'fixture' || !browserName || !this.isMeasuredStep(step)) {
      return undefined;
    }

    const stepIdentifier = buildTestStepIdentifier(step);
    return stepIdentifier.name === '' ? undefined : {browserName, caseIdentifier: buildTestCaseIdentifier(test), stepIdentifier};
  }

  /**
   * Write data to all presenters concurrently
   *
   * @param content chunk of measured tests and steps
   */
  private async writeToPresenters(content: ResultAccumulator): Promise<void> {
    this.runCondition ??= Object.values(content)
      .map(steps => steps[testCaseParent]?.conditions?.description)
      .find(description => typeof description === 'string');
    await Promise.allSettled(this.presenters.map(async presenter => presenter.write(content)));
  }

  /**
   * Retain the final metrics that budgets refer to, without keeping large payloads like heap dumps in memory
   *
   * @param results result accumulator after the 'onStop' measurement
   */
  private captureFinalMetrics(results: ResultAccumulator) {
    if (!this.options.budgets) {
      return;
    }

    this.budgetStore.push(...budgetSamplesOf(results, this.options.budgets.rules.map(rule => rule.metric), this.testNames));
  }

  /**
   * Evaluate budgets and fail the run on violations, if configured.
   * The status is also returned from `onEnd`, as Playwright may pass a copy of the result.
   *
   * @param result result of the full test run
   */
  private async enforceBudgets(result: FullResult): Promise<BudgetEvaluation | undefined> {
    if (!this.options.budgets) {
      return undefined;
    }

    try {
      const shouldFail = (this.options.budgets.onViolation ?? 'fail') === 'fail';
      const {rules} = this.options.budgets;
      const evaluation = evaluateBudgetRules(this.budgetStore, rules, await this.resolveBudgetRules(rules));
      logBudgetEvaluation(evaluation, shouldFail);

      if (shouldFail && evaluation.violations.length > 0 && result.status === 'passed') {
        result.status = 'failed';
      }

      return evaluation;
    } catch (error) {
      Logger.error('Error evaluating budgets', String(error));
      return undefined;
    }
  }

  /**
   * Baselines of the relative budget rules from the first presenter that resolves them, e.g. the comparison presenter.
   * A rule without baselines is skipped, so a failing presenter can't stop the other rules from being enforced.
   *
   * @param rules budget rules from the options
   */
  private async resolveBudgetRules(rules: BudgetRule[]): Promise<Array<BudgetRuleResolution | undefined>> {
    if (!rules.some(rule => isRelativeBudgetRule(rule))) {
      return [];
    }

    const condition = this.runCondition ?? unthrottledDescription;
    const resolver = this.presenters.find(presenter => presenter.resolveBudgetRules !== undefined);
    let resolutions: unknown = [];
    let reason = 'No presenter resolves baselines, configure the comparisonPresenter';
    if (resolver?.resolveBudgetRules) {
      try {
        resolutions = await resolver.resolveBudgetRules({rules, samples: this.budgetStore, condition});
        reason = 'No baseline was resolved';
      } catch (error) {
        reason = `Resolving the baselines failed: ${String(error)}`;
      }
    }

    return resolutionsFor(rules, resolutions, {condition, reason});
  }

  /**
   * Add new `TestPerformance` with identifier
   *
   * @param caseId identifier for case
   * @param stepId identifier for step
   * @param name human friendly identifier
   */
  private createTestPerformance(caseId: string, stepId: string, name: string): ResultAccumulator {
    this.idToNameMapping.set(caseId, name);
    return {
      [caseId]: {
        [stepId]: buildTestPerformance(name),
      },
    };
  }

  /**
   * Destroys sampling for metrics
   *
   * @param caseId identifier for case
   * @param stepId identifier for step
   * @param hook playwright hook
   */
  private destroySamplingRunner(caseId: string, stepId: string, hook: Hooks) {
    this.samplingRunner.get(hook)?.get(caseId + stepId)?.call(this);
    this.samplingRunner.get(hook)?.delete(caseId + stepId);
  }

  /**
   * Execute metrics gathering for metrics
   *
   * @param results result accumulator
   * @param caseId identifier for case
   * @param stepId identifier for step
   * @param hook playwright hook
   * @param hookOrder playwright hook order
   * @param browser which settings and metrics to use
   */
  // eslint-disable-next-line max-params -- the reporter specs replace and assert it with these positional arguments
  private async executeMetrics(results: ResultAccumulator, caseId: string, stepId: string, hook: Hooks, hookOrder: HookOrder, browser: SupportedBrowsers) {
    if (hookOrder === 'onSampling') {
      await this.executeSamplingMetrics(results, caseId, stepId, hook, browser);
      return;
    }

    const metrics = this.options.browsers[browser]?.[hook]?.metrics ?? [];
    if (metrics.length > 0) {
      Logger.info('Fetching metrics', ...metrics.map(m => m.name));
    }

    const {metricsEngine} = this.getWorkerOfCase(caseId);
    const startOfTrigger = Date.now();
    const resolvedMetrics = await Promise.all(metrics.map(async metric => metricsEngine.getMetric(metric, hookOrder)));
    const endOfTrigger = Date.now();

    const performance = results[caseId]?.[stepId];
    if (performance === undefined) {
      throw new Error(`No measurement was started for step ${stepId} of test ${caseId}`);
    }

    performance[HookOrderToMeasurementOrder[hookOrder]] = endOfTrigger;
    performance[HookOrderToMeasurementOffsetOrder[hookOrder]] = endOfTrigger - startOfTrigger;
    performance[HookOrderToMetricOrder[hookOrder]].push(...resolvedMetrics.filter(m => m !== undefined).flat());
    if (hookOrder === 'onStop') {
      performance.stopMetrics.push(...scorePages(performance.stopMetrics, this.options.scoring));
    }
  }

  /**
   * Setup sampling for metrics
   *
   * @param results result accumulator
   * @param caseId identifier for case
   * @param stepId identifier for step
   * @param hook playwright hook
   * @param browser which settings and metrics to use
   */
  // eslint-disable-next-line max-params -- the reporter specs call it with these positional arguments
  private async executeSamplingMetrics(results: ResultAccumulator, caseId: string, stepId: string, hook: Hooks, browser: SupportedBrowsers) {
    const samplingConfig = this.options.browsers[browser]?.sampling?.metrics;
    if (!samplingConfig) {
      return;
    }

    const worker = this.getWorkerOfCase(caseId);
    // Every sampling metric has its own interval, which all have to be cleared at the end of the test or step
    const intervals = samplingConfig.map(samplingItem => setInterval(async () => this.sampleMetric(results, worker, samplingItem.metric), samplingItem.samplingTimeoutInMilliseconds));
    this.samplingRunner.get(hook)?.set(caseId + stepId, () => {
      for (const interval of intervals) {
        clearInterval(interval);
      }
    });
  }

  /**
   * Measure a sampling metric and write it as a sample of the latest test or step of the worker
   *
   * @param results result accumulator
   * @param worker worker that runs the test
   * @param metric sampling metric
   */
  private async sampleMetric(results: ResultAccumulator, worker: WorkerContext, metric: BrowserMetricObserver) {
    const startOfTrigger = Date.now();
    const metricsResponse = await worker.metricsEngine.getMetric(metric, 'onSampling');
    const endOfTrigger = Date.now();

    // The worker runs one test at a time, so its latest test or step is the one being sampled
    const {latestCaseId, latestStepId, latestName} = worker;
    if (!metricsResponse || !latestCaseId || !latestStepId || !latestName) {
      return;
    }

    const target = {caseId: latestCaseId, stepId: latestStepId, name: latestName};
    await this.writeToPresenters(sampledChunkOf(results, target, {metrics: metricsResponse, end: endOfTrigger, duration: endOfTrigger - startOfTrigger}));
  }

  /**
   * Forward the measurements, which `withPerformance` attached to the test, to the presenters
   *
   * @param result result of the test with the attachments
   */
  private async readWorkerMeasurements(result: ReportedTestResult) {
    const attachment = result.attachments.find(candidate => candidate.name === measurementsAttachmentName);
    if (!attachment?.body) {
      return;
    }

    const measurements = parseWorkerMeasurements(attachment.body);
    if ('error' in measurements) {
      Logger.error('Invalid measurements attached to test', measurements.error);
      return;
    }

    // Sequentially, as presenters expect the chunks in order of measurement
    for (const chunk of measurements.chunks) {
      this.captureFinalMetrics(chunk);
      // eslint-disable-next-line no-await-in-loop -- keeps the order of the chunks for the presenters
      await this.writeToPresenters(chunk);
    }
  }

  /**
   * Context of the worker that runs a test
   *
   * @param result result of the test, which contains the parallel index of the worker
   */
  private getWorker(result: Pick<ReportedTestResult, 'parallelIndex'>): WorkerContext {
    const index = this.options.debuggingPort?.perWorker ? result.parallelIndex : 0;
    let worker = this.workers.get(index);
    if (!worker) {
      worker = {metricsEngine: index === 0 ? this.metricsEngine : new MetricsEngine(), hookQueue: Promise.resolve()};
      this.workers.set(index, worker);
    }

    return worker;
  }

  /**
   * Context of the worker that runs a test, falling back to the first worker
   *
   * @param caseId identifier for case
   */
  private getWorkerOfCase(caseId: string): WorkerContext {
    return this.caseToWorker.get(caseId) ?? this.getWorker({parallelIndex: 0});
  }

  /**
   * Point the browser connection to the debugging port of the worker
   *
   * @param browserDetails project settings of playwright
   * @param result result of the test, which contains the parallel index of the worker
   */
  private withDebuggingPort(browserDetails: ProjectSettings, result: Pick<ReportedTestResult, 'parallelIndex'>): ProjectSettings {
    const {debuggingPort} = this.options;
    if (!debuggingPort?.perWorker) {
      return browserDetails;
    }

    const {launchOptions} = browserDetails;
    const args = launchOptions?.args ?? [];
    const base = debuggingPort.base ?? configuredDebuggingPortOf(args) ?? defaultDebuggingPort;

    return {...browserDetails, launchOptions: {...launchOptions, args: withDebuggingPortArgument(args, base + result.parallelIndex)}};
  }
}

