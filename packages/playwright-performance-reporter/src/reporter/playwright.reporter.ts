import {
  EventEmitter,
} from 'node:events';
import process from 'node:process';
import {
  type FullConfig,
  type FullResult,
  type Reporter,
  type Suite,
} from '@playwright/test/reporter';
import {
  type SupportedBrowsers,
  type HookOrder,
  testCaseParent,
  type ResultAccumulator,
  type PresenterWriter,
  defaultDebuggingPort,
  type AppliedConditions,
  type RunMetadata,
  type SnapshotOptions,
  Logger,
  collectRunMetadata,
  shardCurrentMetadataKey,
  shardTotalMetadataKey,
} from '@test-metrics/core';
import {
  type Options,
  type BrowserClient,
  type BrowserMetricObserver,
  type ProjectSettings,
  MetricsEngine,
  resolveSnapshotOptions,
} from '@test-metrics/metrics-engine';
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
  sampledChunkOf,
  resolveBrowserConditions,
  configuredDebuggingPortOf,
  withDebuggingPortArgument,
  enqueueHook,
  finishPresenters,
  notifyBudgetEvaluation,
  parseWorkerMeasurements,
  presentersOf,
  resolveBudgetAnnotation,
  withHookMeasurement,
  writeToPresenters,
  BudgetLedger,
  SamplingTimers,
} from '../helpers';
import {
  type MeasuredStep,
  type MeasurementTarget,
  type WorkerContext,
} from './reporter.interfaces';

/**
 * Playwright reporter that measures the configured metrics on every test and step and hands the chunks to the presenters
 */
export class PerformanceReporter implements Reporter {
  /**
   * Snapshot options of the user, merged per key over the defaults
   */
  protected readonly snapshotOptions: SnapshotOptions;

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
   * Intervals of the sampled metrics of the running tests and steps
   */
  private readonly samplingTimers = new SamplingTimers();

  /**
   * Final metrics, test names and conditions the budgets are evaluated against
   */
  private readonly budgetLedger: BudgetLedger;

  /**
   * Validated throttling conditions per browser
   */
  private readonly conditions: Partial<Record<SupportedBrowsers, AppliedConditions>>;

  /**
   * Whether a step is measured
   */
  private readonly isMeasuredStep: (step: ReportedTestStep) => boolean;

  /**
   * Information about the run, written to every test
   */
  private readonly metadata: RunMetadata;

  /**
   * Whether this run is one shard of a sharded run, also with a single shard
   */
  private isSharded = false;

  /**
   * Whether any test ended, which none does e.g. with `--list`
   */
  private hasEndedTest = false;

  constructor(private readonly options: Options) {
    if (options.maxListeners !== undefined) {
      EventEmitter.setMaxListeners(options.maxListeners);
    }

    this.budgetLedger = new BudgetLedger(options.budgets);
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
    this.snapshotOptions = resolveSnapshotOptions(options.snapshots);
    this.metricsEngine = new MetricsEngine(this.snapshotOptions);
    this.presenters = presentersOf(options.presenters);
  }

  /**
   * Record the shard of a sharded run (`--shard`) in the metadata of every test, so merges and the history can group shards
   *
   * @param config resolved config of the run
   * @param _suite root suite of the run
   */
  public onBegin(config: FullConfig, _suite: Suite): void {
    if (config.shard !== null) {
      this.isSharded = true;
      Object.assign(this.metadata, {[shardCurrentMetadataKey]: String(config.shard.current), [shardTotalMetadataKey]: String(config.shard.total)});
    }
  }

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

    // Enforce budgets before closing presenters, so a failing presenter can't skip it.
    // The status is also returned, as Playwright may pass a copy of the result.
    const annotate = resolveBudgetAnnotation(this.options.budgets?.annotate, process.env);
    // Another shard may check a rule this one didn't, and a run without tests checks none
    const verdict = await this.budgetLedger.evaluate(this.presenters, annotate, this.hasEndedTest && !this.isSharded);
    if (verdict) {
      if (verdict.failsRun && result.status === 'passed') {
        result.status = 'failed';
      }

      await notifyBudgetEvaluation(this.presenters, verdict.evaluation);
    }

    await finishPresenters(this.presenters, result.status !== 'passed' && this.options.deleteOnFailure);
    return {status: result.status};
  }

  public async onTestBegin(test: ReportedTestCase, result: ReportedTestResult): Promise<void> {
    return enqueueHook(this.getWorker(result), 'testBegin', async () => this.handleTestBegin(test, result));
  }

  public async onTestEnd(test: ReportedTestCase, result: ReportedTestResult): Promise<void> {
    this.hasEndedTest = true;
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
    this.budgetLedger.nameTest(id, name);
    const results = this.createTestPerformance(id, testCaseParent, name);
    const testPerformance = results[id]?.[testCaseParent];
    if (testPerformance !== undefined) {
      const conditions = this.conditions[browserName];
      Object.assign(testPerformance, {execution: {repeatEachIndex: test.repeatEachIndex, retry: result.retry}, metadata: this.metadata}, conditions ? {conditions} : {});
    }

    await this.executeMetrics({
      results, caseId: id, stepId: testCaseParent, hook: 'onTest', browser: browserName,
    }, 'onStart');
    await this.writeToPresenters(results);

    const samplingResults = this.createTestPerformance(id, testCaseParent, name);
    await this.executeMetrics({
      results: samplingResults, caseId: id, stepId: testCaseParent, hook: 'onTest', browser: browserName,
    }, 'onSampling');
  }

  /**
   * Measure at onTestEnd
   */
  private async handleTestEnd(test: ReportedTestCase, result: ReportedTestResult) {
    if (this.options.mode === 'fixture') {
      // Groups the repeats of the test for aggregated budgets, as in port mode
      const {id, name} = buildTestCaseIdentifier(test);
      this.budgetLedger.nameTest(id, name);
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

    this.samplingTimers.stop({hook: 'onTest', caseId: id, stepId: testCaseParent});
    const results = this.createTestPerformance(id, testCaseParent, name);
    await this.executeMetrics({
      results, caseId: id, stepId: testCaseParent, hook: 'onTest', browser: browserName,
    }, 'onStop');
    this.budgetLedger.record([results]);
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

    const {caseIdentifier, stepIdentifier} = measured;
    const worker = this.getWorker(result);
    Object.assign(worker, {latestCaseId: caseIdentifier.id, latestStepId: stepIdentifier.id, latestName: stepIdentifier.name});

    await this.writeToPresenters(await this.measureStep(measured, 'onStart'));
    await this.measureStep(measured, 'onSampling');
  }

  /**
   * Measure at onStepEnd
   */
  private async handleStepEnd(test: ReportedTestCase, result: ReportedTestResult, step: ReportedTestStep) {
    const measured = this.measuredStepOf(test, result, step);
    if (!measured) {
      return;
    }

    this.samplingTimers.stop({hook: 'onTestStep', caseId: measured.caseIdentifier.id, stepId: measured.stepIdentifier.id});
    const results = await this.measureStep(measured, 'onStop');
    this.budgetLedger.record([results]);
    await this.writeToPresenters(results);
  }

  /**
   * Run the step observers at one point of the step, each point into its own results
   *
   * @param measured browser and identifiers of the step
   * @param hookOrder whether the observers start, sample or stop
   */
  private async measureStep(measured: MeasuredStep, hookOrder: HookOrder): Promise<ResultAccumulator> {
    const {browserName, caseIdentifier, stepIdentifier} = measured;
    const results = this.createTestPerformance(caseIdentifier.id, stepIdentifier.id, stepIdentifier.name);
    await this.executeMetrics({
      results, caseId: caseIdentifier.id, stepId: stepIdentifier.id, hook: 'onTestStep', browser: browserName,
    }, hookOrder);
    return results;
  }

  /**
   * Browser and identifiers of a step the port mode measures
   *
   * @param test Playwright test the step belongs to
   * @param result result of the test, which contains the parallel index of the worker
   * @param step Playwright step that begins or ends
   * @returns undefined if the step is not measured: in the fixture mode, without a stable browser, when the step is not selected or the root of the suite
   */
  private measuredStepOf(test: ReportedTestCase, result: ReportedTestResult, step: ReportedTestStep): MeasuredStep | undefined {
    const browserName = this.getWorker(result).metricsEngine.getBrowser();
    if (this.options.mode === 'fixture' || !browserName || !this.isMeasuredStep(step)) {
      return undefined;
    }

    const stepIdentifier = buildTestStepIdentifier(step);
    return stepIdentifier.name === '' ? undefined : {browserName, caseIdentifier: buildTestCaseIdentifier(test), stepIdentifier};
  }

  /**
   * Write a chunk to all presenters, noting the conditions of the run for relative budgets
   *
   * @param content chunk of measured tests and steps
   */
  private async writeToPresenters(content: ResultAccumulator): Promise<void> {
    this.budgetLedger.noteRunCondition(content);
    await writeToPresenters(this.presenters, content);
  }

  /**
   * Add new `TestPerformance` with identifier
   *
   * @param caseId identifier for case
   * @param stepId identifier for step
   * @param name human friendly identifier
   */
  private createTestPerformance(caseId: string, stepId: string, name: string): ResultAccumulator {
    return {
      [caseId]: {
        [stepId]: buildTestPerformance(name),
      },
    };
  }

  /**
   * Execute metrics gathering for metrics
   *
   * @param target test or step to measure, its hook and browser, and the results to write into
   * @param hookOrder playwright hook order
   */
  private async executeMetrics(target: MeasurementTarget, hookOrder: HookOrder) {
    if (hookOrder === 'onSampling') {
      await this.executeSamplingMetrics(target);
      return;
    }

    const {results, caseId, stepId, hook, browser} = target;

    const metrics = this.options.browsers[browser]?.[hook]?.metrics ?? [];
    if (metrics.length > 0) {
      Logger.info('Fetching metrics', ...metrics.map(m => m.name));
    }

    const {metricsEngine} = this.getWorkerOfCase(caseId);
    const startOfTrigger = Date.now();
    const resolvedMetrics = await Promise.all(metrics.map(async metric => metricsEngine.getMetric(metric, hookOrder)));
    const endOfTrigger = Date.now();

    const steps = results[caseId];
    const performance = steps?.[stepId];
    if (steps === undefined || performance === undefined) {
      throw new Error(`No measurement was started for step ${stepId} of test ${caseId}`);
    }

    steps[stepId] = withHookMeasurement(performance, {
      hookOrder, metrics: resolvedMetrics.filter(m => m !== undefined).flat(), end: endOfTrigger, duration: endOfTrigger - startOfTrigger,
    }, this.options.scoring);
  }

  /**
   * Setup sampling for metrics
   *
   * @param target test or step to sample, its hook and browser, and the results to write into
   */
  private async executeSamplingMetrics({results, caseId, stepId, hook, browser}: MeasurementTarget) {
    const samplingConfig = this.options.browsers[browser]?.sampling?.metrics;
    if (!samplingConfig) {
      return;
    }

    const worker = this.getWorkerOfCase(caseId);
    this.samplingTimers.start({hook, caseId, stepId}, samplingConfig.map(samplingItem => ({
      intervalInMilliseconds: samplingItem.samplingTimeoutInMilliseconds,
      sample: async () => this.sampleMetric(results, worker, samplingItem.metric),
    })));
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

    this.budgetLedger.record(measurements.chunks);

    // Sequentially, as presenters expect the chunks in order of measurement
    for (const chunk of measurements.chunks) {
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
      worker = {metricsEngine: index === 0 ? this.metricsEngine : new MetricsEngine(this.snapshotOptions), hookQueue: Promise.resolve()};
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

