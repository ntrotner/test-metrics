import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import {
  type BudgetResolutionInput,
  type BudgetRuleResolution,
  type PresenterWriter,
  type ResultAccumulator,
  assignConfig,
  unthrottledDescription,
  Logger,
} from '@test-metrics/core';
import {
  JsonChunkPresenter,
} from '../json-chunk';
import {
  buildStepComparisons,
  collectEntities,
  compareRuns,
  splitRuns,
} from '../helpers/performance/compare-runs';
import {
  resolveBudgetBaselines,
} from '../helpers/performance/comparison-baseline';
import {
  missingMetricsOf,
} from '../helpers/performance/summarize-run';
import {
  toRunRecord,
} from '../helpers/performance/run-record';
import {
  type LoadedRun,
  loadHistory,
  readStagedRun,
} from '../helpers/platform/run-history';
import {
  type HistoryStoreChange,
} from '../helpers/platform/history-store';
import {
  renderComparisonHtml,
} from './comparison.template';
import {
  type ComparisonPresenterOptions,
  type ComparisonReport,
  type ExcludedRun,
  type RunSummary,
  type StepComparison,
} from './comparison.interfaces';

/**
 * Throttling a run was measured under
 *
 * @param run summary of the run
 */
function conditionsOf(run: RunSummary): string {
  return run.conditions ?? unthrottledDescription;
}

/**
 * Reference to a run in the report
 *
 * @param run summary of the run
 */
function describeRun(run: RunSummary) {
  return {id: run.id, file: run.file, startedAt: new Date(run.startedAt).toISOString()};
}

/**
 * Escape a text for a regular expression
 *
 * @param text literal text
 */
function escapeRegExp(text: string): string {
  return text.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
}

/**
 * Compare the current run against previous runs and write a json and html report
 */
export class ComparisonPresenter implements PresenterWriter {
  /**
   * Writer of the json chunks of the current run into the staging directory, created on the first write
   */
  private jsonChunkPresenter: JsonChunkPresenter | undefined;

  /**
   * Temporary directory outside of the history, where the current run is staged until it's condensed
   */
  private stagingDir: string | undefined;

  /**
   * Previous runs, loaded while the tests are running
   */
  private history: Promise<{runs: RunSummary[]; excluded: ExcludedRun[]}> | undefined;

  /**
   * Result of closing, to generate the reports only once
   */
  private closing: Promise<boolean> | undefined;

  /**
   * Comparison of the current run, once closed
   */
  private report: ComparisonReport | undefined;

  /**
   * File name of the current run in the history
   */
  private readonly runFile: string;

  /**
   * Settings for the comparison builder
   */
  private readonly settings: ComparisonReport['settings'];

  /**
   * Options for the whole comparison presenter
   */
  private readonly options: Required<ComparisonPresenterOptions> = {
    requiredMetrics: [
      'JSHeapUsedSize',
      'TaskDuration',
      'ScriptDuration',
      'totalNetworkRequests',
      'totalNetworkTransferSize',
      'cpuProfileActiveTime',
    ],
    comparedMetrics: [],
    bandPercentile: 0.05,
    historyDir: '',
    outputDir: '',
    historyStore: undefined,
    recentRuns: 3,
    baselineWindow: 20,
    relativeThreshold: 0.1,
    zScoreThreshold: 2,
    minBaselineRuns: 3,
    visualReportOutputFile: 'performance-comparison.html',
    inlineAssets: true,
    jsonReportOutputFile: 'performance-comparison.json',
    runFilePrefix: 'performance-run',
    maxHistoryRuns: 200,
    runSortValue: ((run: RunSummary) => run.startedAt),
    runLabel: ((run: RunSummary) => new Date(run.startedAt).toLocaleString()),
  };

  constructor(options: ComparisonPresenterOptions) {
    assignConfig(this.options, options);
    if (!Number.isInteger(this.options.maxHistoryRuns) || this.options.maxHistoryRuns < 1) {
      throw new Error('Invalid comparison presenter: "maxHistoryRuns" must be a positive integer');
    }

    this.runFile = `${this.options.runFilePrefix}-${new Date().toISOString().replaceAll(':', '-')}.json`;

    fs.mkdirSync(this.options.historyDir, {recursive: true});
    fs.mkdirSync(this.options.outputDir, {recursive: true});

    this.settings = {
      requiredMetrics: this.options.requiredMetrics,
      comparedMetrics: this.options.comparedMetrics.length > 0 ? this.options.comparedMetrics : undefined,
      bandPercentile: this.options.bandPercentile,
      recentRuns: this.options.recentRuns,
      baselineWindow: this.options.baselineWindow,
      relativeThreshold: this.options.relativeThreshold,
      zScoreThreshold: this.options.zScoreThreshold,
      minBaselineRuns: this.options.minBaselineRuns,
    };
  }

  /**
   * @inheritdoc
   */
  public async write(content: ResultAccumulator): Promise<boolean> {
    return this.initialize().write(content);
  }

  /**
   * Finish the current run and generate the comparison
   */
  public async close(): Promise<boolean> {
    this.closing ??= this.finish();
    return this.closing;
  }

  /**
   * Resolve the baselines of relative budget rules from the compact records of previous runs.
   * The current run is never part of its own baseline, and the required metrics of the comparison don't apply.
   *
   * @param input rules, final metrics and conditions of the current run
   */
  public async resolveBudgetRules(input: BudgetResolutionInput): Promise<Array<BudgetRuleResolution | undefined>> {
    const {runs} = await this.loadHistory();
    return resolveBudgetBaselines(runs.filter(run => run.file !== this.runFile), input, this.settings);
  }

  /**
   * Remove current run from the history and the generated reports, and push its deletion to the store
   */
  public async delete(): Promise<boolean> {
    if (!this.jsonChunkPresenter) {
      // Reports in the output directory belong to a previous run
      return true;
    }

    await this.close();

    for (const filePath of [this.getRunPath(), this.getVisualReportPath(), this.getJsonReportPath()]) {
      fs.rmSync(filePath, {force: true, maxRetries: 5, retryDelay: 500});
    }

    await this.pushHistory({written: [], deleted: [this.runFile]});
    return true;
  }

  /**
   * Comparison of the current run, available once the presenter is closed.
   * Closes the presenter, so call it only after all tests ran, e.g. from the `close` of another presenter.
   *
   * @returns the report, or undefined if nothing was measured or the comparison failed
   */
  public async getReport(): Promise<ComparisonReport | undefined> {
    await this.close();
    return this.report;
  }

  /**
   * Read the compact records of previous runs once, while the tests are running
   */
  private async loadHistory(): Promise<{runs: RunSummary[]; excluded: ExcludedRun[]}> {
    this.history ??= this.readHistory();
    return this.history;
  }

  /**
   * Fill the history directory from the store, then read it
   */
  private async readHistory(): Promise<{runs: RunSummary[]; excluded: ExcludedRun[]}> {
    await this.pullHistory();
    return loadHistory(this.options.historyDir, [this.getRunPath(), this.getVisualReportPath(), this.getJsonReportPath()]);
  }

  /**
   * Download the history from the store, if one is set.
   * A failure only costs the remote records, so the run continues on the local files.
   */
  private async pullHistory(): Promise<void> {
    try {
      await this.options.historyStore?.pull(this.options.historyDir);
    } catch (error) {
      Logger.warning(`Failed to pull the comparison history: ${String(error)}`);
    }
  }

  /**
   * Read the history and create the staged json chunk file of the current run
   */
  private initialize(): JsonChunkPresenter {
    void this.loadHistory();
    this.stagingDir ??= fs.mkdtempSync(path.join(os.tmpdir(), 'comparison-staging-'));
    this.jsonChunkPresenter ??= new JsonChunkPresenter({outputDir: this.stagingDir, outputFile: this.runFile});
    return this.jsonChunkPresenter;
  }

  /**
   * Close the current run and write the reports
   */
  private async finish(): Promise<boolean> {
    if (!this.jsonChunkPresenter || !this.stagingDir) {
      // Nothing was measured, so there is nothing to compare
      return true;
    }

    try {
      if (!await this.jsonChunkPresenter.close()) {
        return false;
      }

      const loaded = await readStagedRun(path.join(this.stagingDir, this.runFile), this.runFile, this.settings.bandPercentile);
      if ('run' in loaded) {
        await fs.promises.writeFile(this.getRunPath(), JSON.stringify(toRunRecord(loaded.run)));
        const deleted = await this.pruneHistory(loaded.run);
        await this.pushHistory({written: [this.runFile], deleted});
      }

      const {report, runs} = await this.compare(loaded);
      this.report = report;
      await fs.promises.writeFile(this.getJsonReportPath(), JSON.stringify(report, null, 2));
      await fs.promises.writeFile(this.getVisualReportPath(), renderComparisonHtml(report, runs, {sortValue: this.options.runSortValue, label: this.options.runLabel, inlineAssets: this.options.inlineAssets}));
      Logger.info(report.message);
      return true;
    } catch (error) {
      Logger.error(`Failed to compare runs: ${String(error)}`);
      return false;
    } finally {
      fs.rmSync(this.stagingDir, {recursive: true, force: true});
    }
  }

  /**
   * Delete the oldest compact records of this presenter beyond `maxHistoryRuns`, once the current run was written.
   * Records of other prefixes, legacy json chunks and unreadable files are never deleted.
   * Failures are ignored, as the next run cleans up again.
   *
   * @param current summary of the current run
   * @returns names of the deleted records, none if pruning failed
   */
  private async pruneHistory(current: RunSummary): Promise<string[]> {
    try {
      const pattern = new RegExp(`^${escapeRegExp(this.options.runFilePrefix)}-\\d{4}-\\d{2}-\\d{2}T\\d{2}-\\d{2}-\\d{2}\\.\\d{3}Z\\.json$`);
      const {runs} = await this.loadHistory();
      const previous = runs
        .filter(run => run.file !== current.file && pattern.test(run.file))
        .toSorted((a, b) => b.startedAt - a.startedAt);
      const deleted = previous.slice(this.options.maxHistoryRuns - 1).map(run => run.file);
      await Promise.all(deleted.map(async file => fs.promises.rm(path.join(this.options.historyDir, file), {force: true})));
      return deleted;
    } catch (error) {
      Logger.warning(`Failed to prune the comparison history: ${String(error)}`);
      return [];
    }
  }

  /**
   * Persist the changes of this run to the store, if one is set.
   * A failure only costs the remote copy, the local history and the reports stay intact.
   *
   * @param change records written and deleted in the history directory
   */
  private async pushHistory(change: Omit<HistoryStoreChange, 'directory'>): Promise<void> {
    try {
      await this.options.historyStore?.push({directory: this.options.historyDir, ...change});
    } catch (error) {
      Logger.warning(`Failed to push the comparison history: ${String(error)}`);
    }
  }

  /**
   * Compare current run against the history
   *
   * @param loaded current run, condensed from its staged json chunks
   */
  private async compare(loaded: LoadedRun): Promise<{report: ComparisonReport; runs: RunSummary[]}> {
    const history = await this.loadHistory();

    const report: ComparisonReport = {
      schemaVersion: 1,
      generatedAt: new Date().toISOString(),
      status: 'ok',
      message: '',
      recentRuns: [],
      baselineRuns: [],
      excludedRuns: history.excluded,
      settings: this.settings,
      steps: [],
    };

    const missingMetrics = 'run' in loaded ? missingMetricsOf(loaded.run, this.settings.requiredMetrics) : [];
    if ('excluded' in loaded || missingMetrics.length > 0) {
      const reason = 'excluded' in loaded ? loaded.excluded.reason : `Missing required metrics (${missingMetrics.join(', ')})`;
      report.status = 'invalid-current-run';
      report.message = `Current run can't be compared: ${reason}. Make sure the observers of these metrics are configured.`;
      return {report, runs: []};
    }

    const current = loaded.run;
    report.conditions = conditionsOf(current);
    // Budgets use every previous run, the comparison only the ones with the required metrics
    const completeRuns = history.runs.filter(run => missingMetricsOf(run, this.settings.requiredMetrics).length === 0);
    // Runs under other throttling are not comparable, e.g. a CPU slowdown would look like a regression
    const comparableRuns = completeRuns.filter(run => conditionsOf(run) === report.conditions);
    report.excludedRuns = [
      ...history.excluded,
      ...history.runs
        .map(run => ({run, missing: missingMetricsOf(run, this.settings.requiredMetrics)}))
        .filter(({missing}) => missing.length > 0)
        .map(({run, missing}) => ({file: run.file, reason: 'Missing required metrics', missingMetrics: missing})),
      ...completeRuns
        .filter(run => conditionsOf(run) !== report.conditions)
        .map(run => ({file: run.file, reason: `Different measurement conditions: ${conditionsOf(run)}`})),
    ];
    const {recent, baseline} = splitRuns(comparableRuns, current, this.settings);
    const comparisons = compareRuns(recent, baseline, this.settings);
    report.currentRun = describeRun(current);
    report.recentRuns = recent.map(run => describeRun(run));
    report.baselineRuns = baseline.map(run => describeRun(run));
    report.steps = buildStepComparisons(collectEntities([...baseline, ...recent]), comparisons);

    if (baseline.length === 0) {
      report.status = 'no-baseline';
      report.message = `No previous runs with the required metrics in ${this.options.historyDir}. The current run is the baseline for the next comparison.`;
      report.steps = report.steps.map(step => ({...step, changes: []}));
    } else {
      const count = (status: StepComparison['status']) => report.steps.filter(step => step.kind === 'step' && step.status === status).length;
      const stepCount = report.steps.filter(step => step.kind === 'step').length;
      report.message = `Compared ${stepCount} step(s) of the latest ${recent.length} run(s) to the median of ${baseline.length} earlier run(s): `
        + `${count('regressed')} regressed, ${count('improved')} improved, ${count('mixed')} mixed, ${count('missing')} missing, ${count('new')} new.`;
      if (baseline.length < this.settings.minBaselineRuns) {
        report.status = 'low-confidence';
        report.message += ` Noise can't be separated from real changes with less than ${this.settings.minBaselineRuns} previous runs, so every change above the relative threshold is reported.`;
      }
    }

    return {report, runs: [...baseline, ...recent]};
  }

  private getVisualReportPath(): string {
    return path.join(this.options.outputDir, this.options.visualReportOutputFile);
  }

  private getJsonReportPath(): string {
    return path.join(this.options.outputDir, this.options.jsonReportOutputFile);
  }

  private getRunPath(): string {
    return path.join(this.options.historyDir, this.runFile);
  }
}
