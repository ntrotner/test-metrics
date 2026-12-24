import path from 'node:path';
import fs from 'node:fs';
import process from 'node:process';
import {
  type PresenterWriter,
  type ResultAccumulator,
  type TestPerformance,
  Logger,
  testCaseParent,
} from '@test-metrics/core';
import {
  diffState,
  isEmptyStateDiff,
  maskState,
} from '../helpers/performance/diff-state';
import {
  type StateDiff,
  type StateMaskOptions,
  type StateSnapshot,
} from '../helpers/performance/diff-state/diff-state.interfaces';
import {
  isUpdateRequested,
  readStateBaseline,
  stateBaselineVersion,
  writeStateBaseline,
} from '../helpers/platform/state-baseline';
import {
  appStateMetricPrefix,
  entryKeySeparator,
  markdownExtension,
  stateReportVersion,
} from './state-comparison.consts';
import {
  type CollectedState,
  type StateComparisonPresenterOptions,
  type StateComparisonReport,
} from './state-comparison.interfaces';
import {
  renderStateComparisonMarkdown,
} from './state-comparison.template';

/**
 * The last `appState:*` measurement of a test or step, without the prefix
 *
 * @param performance metrics of a test or step
 */
function extractState(performance: TestPerformance): StateSnapshot | undefined {
  let state: StateSnapshot | undefined;
  for (const {metric} of performance.stopMetrics) {
    const entries = Object.entries(metric)
      .filter((entry): entry is [string, string] => entry[0].startsWith(appStateMetricPrefix) && typeof entry[1] === 'string')
      .map(([key, value]): [string, string] => [key.slice(appStateMetricPrefix.length), value]);
    if (entries.length > 0) {
      state = Object.fromEntries(entries);
    }
  }

  return state;
}

/**
 * Report of the run without differences
 *
 * @param status what happened to the baseline
 */
function buildReport(status: Partial<StateComparisonReport>): StateComparisonReport {
  return {
    version: stateReportVersion, failed: false, baselineCreated: false, baselineUpdated: false, entries: {}, ...status,
  };
}

/**
 * Differences of every entry in the run or the baseline, the entries without a difference left out
 *
 * @param baseline entries of the committed baseline
 * @param current entries of the run
 * @param options paths ignored and masked on both sides
 */
function diffEntries(baseline: Record<string, StateSnapshot>, current: Map<string, StateSnapshot>, options: StateMaskOptions): Record<string, StateDiff> {
  const keys = [...new Set([...Object.keys(baseline), ...current.keys()])].toSorted((left, right) => (left < right ? -1 : Number(left > right)));
  const diffs = keys
    .map((key): [string, StateDiff] => [key, diffState(Object.hasOwn(baseline, key) ? baseline[key] ?? {} : {}, current.get(key) ?? {}, options)])
    .filter(([, diff]) => !isEmptyStateDiff(diff));
  return Object.fromEntries(diffs);
}

/**
 * Compare the application state of every test and step with a committed baseline, and create or update the baseline
 */
export class StateComparisonPresenter implements PresenterWriter {
  /**
   * Locators of the JSON and the Markdown report
   */
  private readonly reportFiles: {json: string; markdown: string};

  /**
   * States in arrival order, so the last measurement of an entry wins
   */
  private readonly states: CollectedState[] = [];

  /**
   * Name of each test case, which the keys of its steps start with
   */
  private readonly testNames = new Map<string, string>();

  /**
   * Status whether writer is usable
   */
  private isClosed = false;

  /**
   * Status whether the output was discarded
   */
  private isDeleted = false;

  /**
   * Result of closing, to compare only once
   */
  private closing: Promise<boolean> | undefined;

  constructor(private readonly options: StateComparisonPresenterOptions) {
    const parsed = path.parse(options.outputFile);
    this.reportFiles = {
      json: path.join(options.outputDir, options.outputFile),
      markdown: path.join(options.outputDir, parsed.dir, `${parsed.name}${markdownExtension}`),
    };
  }

  /**
   * Collect the `appState:*` metrics of the tests and steps, without any I/O
   *
   * @param content metrics of the tests and steps measured since the last write
   */
  public async write(content: ResultAccumulator): Promise<boolean> {
    if (this.isClosed) {
      return false;
    }

    for (const [caseId, steps] of Object.entries(content)) {
      for (const [stepId, performance] of Object.entries(steps)) {
        this.collect(caseId, stepId, performance);
      }
    }

    return true;
  }

  /**
   * Create, update or compare the baseline and write the reports
   */
  public async close(): Promise<boolean> {
    this.isClosed = true;
    this.closing ??= this.flush();
    return this.closing;
  }

  /**
   * Delete the reports, never the committed baseline
   */
  public async delete(): Promise<boolean> {
    this.isClosed = true;
    this.isDeleted = true;
    await this.closing;
    try {
      await Promise.all(Object.values(this.reportFiles).map(async file => fs.promises.rm(file, {force: true})));
      return true;
    } catch (error) {
      Logger.error(`Failed to delete the state comparison reports: ${String(error)}`);
      return false;
    }
  }

  /**
   * Remember the state and the test name of a test or step
   *
   * @param caseId identifier of the test case
   * @param stepId identifier of the step, or the test case parent
   * @param performance metrics of the test or step
   */
  private collect(caseId: string, stepId: string, performance: TestPerformance) {
    if (stepId === testCaseParent && performance.name !== '') {
      this.testNames.set(caseId, performance.name);
    }

    const snapshot = extractState(performance);
    if (snapshot !== undefined) {
      this.states.push({
        caseId, stepId, name: performance.name, snapshot,
      });
    }
  }

  /**
   * Masked state per entry key `<test name> :: <step name>`, the test itself keyed by its name alone
   */
  private buildEntries(): Map<string, StateSnapshot> {
    const entries = new Map<string, StateSnapshot>();
    for (const {caseId, stepId, name, snapshot} of this.states) {
      const testName = this.testNames.get(caseId) ?? caseId;
      const key = stepId === testCaseParent ? testName : `${testName}${entryKeySeparator}${name === '' ? stepId : name}`;
      entries.set(key, maskState(snapshot, this.options));
    }

    return entries;
  }

  /**
   * Compare once and write both reports
   */
  private async flush(): Promise<boolean> {
    if (this.isDeleted) {
      return true;
    }

    try {
      const report = await this.compare();
      await fs.promises.mkdir(path.dirname(this.reportFiles.json), {recursive: true});
      await fs.promises.writeFile(this.reportFiles.json, `${JSON.stringify(report, undefined, 2)}\n`);
      await fs.promises.writeFile(this.reportFiles.markdown, renderStateComparisonMarkdown(report));
      return true;
    } catch (error) {
      Logger.error(`Failed to write the state comparison of ${this.options.baselineFile}: ${String(error)}`);
      return false;
    }
  }

  /**
   * Create or update the baseline, or compare the run with it
   */
  private async compare(): Promise<StateComparisonReport> {
    const current = this.buildEntries();
    const {baselineFile} = this.options;
    if (current.size === 0) {
      Logger.warning(`No appState metrics were collected, the state baseline ${baselineFile} was not touched`);
      return buildReport({});
    }

    if (isUpdateRequested(this.options.update, process.env)) {
      await writeStateBaseline(baselineFile, {version: stateBaselineVersion, entries: Object.fromEntries(current)});
      return buildReport({baselineUpdated: true});
    }

    const result = await readStateBaseline(baselineFile);
    switch (result.status) {
      case 'missing': {
        await writeStateBaseline(baselineFile, {version: stateBaselineVersion, entries: Object.fromEntries(current)});
        return buildReport({baselineCreated: true});
      }

      case 'invalid': {
        return buildReport({failed: true, baselineInvalid: result.reason});
      }

      case 'ok': {
        const entries = diffEntries(result.baseline.entries, current, this.options);
        const failed = this.options.failOnDiff === true && Object.keys(entries).length > 0;
        if (failed) {
          Logger.error(`The state of ${Object.keys(entries).length} test(s) or step(s) differs from the baseline ${baselineFile}`);
        }

        return buildReport({failed, entries});
      }
    }
  }
}
