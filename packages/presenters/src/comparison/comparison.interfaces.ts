import {
  type EventLogEntry,
  type MetricUnit,
} from '@test-metrics/core';
import {
  type runRecordVersion,
} from './comparison.consts';

/**
 * Options for comparison presenter
 */
export type ComparisonPresenterOptions = {
  /**
   * Folder containing the compact records of all previous runs. The current run is written into it as well.
   */
  historyDir: string;

  /**
   * Folder for the comparison reports
   */
  outputDir: string;

  /**
   * Prefix of the compact record of the current run. Defaults to `performance-run`.
   */
  runFilePrefix?: string;

  /**
   * Amount of compact records with the `runFilePrefix` kept in the history, including the current run.
   * Older records are deleted once the current run was written. Defaults to 200.
   */
  maxHistoryRuns?: number;

  /**
   * Visual report. Defaults to `performance-comparison.html`.
   */
  visualReportOutputFile?: string;

  /**
   * Embed Chart.js into the visual report, so it works offline. `false` loads the installed version
   * from cdn.jsdelivr.net instead. Defaults to true.
   */
  inlineAssets?: boolean;

  /**
   * Json report. Defaults to `performance-comparison.json`.
   */
  jsonReportOutputFile?: string;

  /**
   * Metric names a run has to contain to be part of the comparison.
   * Defaults to metrics of `allPerformanceMetrics`, `networkActivity` and `cpuProfiler`.
   */
  requiredMetrics?: string[];

  /**
   * Metric names to compare against the baseline. `entityDuration` is always compared.
   * Defaults to every metric a run contains.
   */
  comparedMetrics?: string[];

  /**
   * Percentile used for the lower band of the timeline chart, between 0 and 0.5.
   * The upper band is its mirror (1 - `bandPercentile`). Defaults to 0.05 (p5/p95).
   */
  bandPercentile?: number;

  /**
   * Amount of latest runs, including the current one, whose median is compared against the baseline.
   * Smooths out a single noisy run. Defaults to 3.
   */
  recentRuns?: number;

  /**
   * Amount of runs before the recent runs used as baseline, and the most previous runs a relative budget uses. Defaults to 20.
   */
  baselineWindow?: number;

  /**
   * Minimum relative change to be reported, e.g. 0.1 for 10%. Defaults to 0.1.
   */
  relativeThreshold?: number;

  /**
   * Minimum robust z-score to be reported, once enough baseline runs exist. Defaults to 2.
   */
  zScoreThreshold?: number;

  /**
   * Amount of previous runs needed to separate noise from real changes. With less runs the report is marked as `low-confidence`
   * and relative budgets are skipped. Defaults to 3.
   */
  minBaselineRuns?: number;

  /**
   * Sort key of a run on the x-axis of the timeline chart. Runs are ordered ascending by this value.
   * Defaults to the time the run was performed.
   */
  runSortValue?: (run: RunSummary) => number;

  /**
   * Label of a run on the x-axis of the timeline chart.
   * Defaults to the date the run was performed.
   */
  runLabel?: (run: RunSummary) => string;
};

/**
 * Semantic of a metric to decide how to condense observations
 * - cumulative: counter that only grows (durations, counts), compared by its growth within the entity
 * - gauge: point in time value (heap size, nodes), compared by its time weighted mean
 * - total: measured once for the whole entity (cpu profile), compared as is
 */
export type MetricKind = 'cumulative' | 'gauge' | 'total';

/**
 * Condensed value of a metric for an entity in a single run
 */
export type MetricSummary = {
  kind: MetricKind;

  /**
   * Value used for the comparison
   */
  value: number;

  /**
   * Value normalized by the entity duration (per second), only for cumulative metrics
   */
  rate?: number | undefined;

  /**
   * Lower percentile (`bandPercentile`) of a gauge within the entity, weighted by time. Otherwise the value.
   */
  lower: number;

  /**
   * Upper percentile (1 - `bandPercentile`) of a gauge within the entity, weighted by time. Otherwise the value.
   */
  upper: number;

  /**
   * Median of a gauge within the entity, weighted by time. Otherwise the value.
   */
  median: number;

  /**
   * Amount of observations the summary is based on
   */
  observations: number;
};

/**
 * Test or test step that is comparable across runs
 */
export type ComparisonEntity = {
  /**
   * Stable identifier across runs
   */
  key: string;
  kind: 'test' | 'step';
  testId: string;
  testName: string;
  stepName?: string | undefined;

  /**
   * Index of the step, if the same step name occurs multiple times in a test
   */
  occurrence?: number | undefined;

  /**
   * Position of the step within its test in order of execution, starting at 1. The test itself is 0.
   */
  order: number;
};

/**
 * Condensed metrics of an entity in a single run
 */
export type EntitySummary = ComparisonEntity & {
  /**
   * Duration of the entity in milliseconds
   */
  duration: number;
  metrics: Record<string, MetricSummary>;

  /**
   * Scripts that ran longest in long animation frames, from the latest measurement of `longAnimationFrames`
   */
  longAnimationFrameScripts?: LongAnimationFrameScript[] | undefined;

  /**
   * What caused the Web Vitals, if `webVitals` was configured with `attribution`
   */
  attribution?: WebVitalsAttribution | undefined;

  /**
   * Numeric values of the final ("onStop") measurements, one per target and execution, which budgets are checked against
   */
  finalMetrics?: Record<string, number[]> | undefined;

  /**
   * Signature of the ordered events of the latest `eventLog` measurement, with its file if one was written
   */
  eventLog?: EventLogSummary | undefined;
};

/**
 * Ordered events of a test or step, from the latest `eventLog` measurement
 */
export type EventLogSummary = {
  /**
   * Hash of the normalised event sequence (`eventLogSignature`)
   */
  signature: string;

  /**
   * Event log file (`eventLogFile`), only written with the `outputDir` of the observer
   */
  file?: string | undefined;

  /**
   * Amount of events of the window (`totalEventLogEvents`), including those beyond `maxEvents`
   */
  totalEvents?: number | undefined;
};

/**
 * Cause of the Web Vitals of a test or step, from its latest measurement
 */
export type WebVitalsAttribution = {
  lcp?: {
    /**
     * Selector of the element, e.g. `img#hero.banner`
     */
    element: string;

    /**
     * Url of the image, empty for text
     */
    url: string;
  };
  cls?: {
    /**
     * Selector of the element that moved in the largest layout shift
     */
    source: string;
  };
  inp?: {
    /**
     * Selector of the target of the slowest interaction
     */
    target: string;

    /**
     * Event of the slowest interaction, e.g. `click`
     */
    eventType: string;
  };
};

/**
 * Script that ran in long animation frames, see `longAnimationFrames`
 */
export type LongAnimationFrameScript = {
  sourceURL: string;
  sourceFunctionName: string;
  invoker: string;
  invokerType: string;
  duration: number;
  forcedStyleAndLayoutDuration: number;
  count: number;
};

/**
 * Condensed result of a single run
 */
export type RunSummary = {
  id: string;
  file: string;
  startedAt: number;

  /**
   * Description of the throttling the run was measured under, `unthrottled` without throttling.
   * Runs without the field count as unthrottled.
   */
  conditions?: string | undefined;

  /**
   * Information about the run, e.g. commit and machine, if recorded by the reporter
   */
  metadata?: Record<string, string> | undefined;
  entities: Record<string, EntitySummary>;
};

/**
 * Compact record of a run in the history
 */
export type RunRecord = RunSummary & {
  version: typeof runRecordVersion;
};

/**
 * History file that was not included in the comparison
 */
export type ExcludedRun = {
  file: string;
  reason: string;
  missingMetrics?: string[] | undefined;
};

/**
 * Verdict of a metric, where `noisy` is a change within the noise of the baseline
 */
export type ComparisonStatus = 'increased' | 'decreased' | 'unchanged' | 'noisy' | 'new' | 'missing';

/**
 * Comparison of a metric of an entity between the current run and the baseline
 */
export type MetricComparison = {
  entityKey: string;
  entityName: string;
  metric: string;
  kind: MetricKind;
  unit: MetricUnit;
  status: ComparisonStatus;

  /**
   * Median of the recent runs
   */
  current?: number | undefined;
  baselineMedian?: number | undefined;

  /**
   * Scaled median absolute deviation of the baseline
   */
  baselineSpread?: number | undefined;
  absoluteChange?: number | undefined;
  relativeChange?: number | undefined;

  /**
   * Change divided by the baseline spread
   */
  zScore?: number | undefined;
  currentRate?: number | undefined;
  baselineRateMedian?: number | undefined;

  /**
   * Amount of recent runs the current value is based on
   */
  recentRuns: number;
  baselineRuns: number;

  /**
   * Values of all included runs, oldest first
   */
  series: Array<{runId: string; value: number | undefined}>;
};

/**
 * Machine readable comparison report
 */
export type ComparisonReport = {
  schemaVersion: 1;
  generatedAt: string;
  status: 'ok' | 'low-confidence' | 'no-baseline' | 'invalid-current-run';
  message: string;
  currentRun?: {id: string; file: string; startedAt: string} | undefined;

  /**
   * Throttling of the current run. Only runs measured under the same conditions are compared.
   */
  conditions?: string | undefined;

  /**
   * Latest runs including the current run, which are compared against the baseline
   */
  recentRuns: Array<{id: string; file: string; startedAt: string}>;
  baselineRuns: Array<{id: string; file: string; startedAt: string}>;
  excludedRuns: ExcludedRun[];
  settings: {
    requiredMetrics: string[];
    comparedMetrics?: string[] | undefined;
    bandPercentile: number;
    recentRuns: number;
    baselineWindow: number;
    relativeThreshold: number;
    zScoreThreshold: number;
    minBaselineRuns: number;
  };
  /**
   * Tests and their steps in order of execution, including their significant changes
   */
  steps: StepComparison[];
};

/**
 * Overall verdict of a test or step
 * - regressed: only increases, improved: only decreases, mixed: both
 */
export type StepStatus = 'regressed' | 'improved' | 'mixed' | 'unchanged' | 'noisy' | 'new' | 'missing';

/**
 * Comparison of a test or step against the baseline
 */
export type StepComparison = ComparisonEntity & {
  name: string;
  status: StepStatus;

  /**
   * Duration of the test or step in milliseconds
   */
  duration: Pick<MetricComparison, 'status' | 'current' | 'baselineMedian' | 'absoluteChange' | 'relativeChange'>;

  /**
   * Significant changes of the test or step sorted by severity
   */
  changes: Array<Omit<MetricComparison, 'entityKey' | 'entityName'>>;

  /**
   * Event sequence of the current run against the most frequent one of the baseline, informational only:
   * it changes neither the status nor the message
   */
  sequence?: SequenceComparison | undefined;
};

/**
 * Whether the event sequence of a test or step differs from the baseline
 */
type SequenceStatus = 'sequence-changed' | 'sequence-unchanged';

/**
 * First event where the current run leaves the baseline; a side that has already ended has no event
 */
type SequenceDivergence = {
  index: number;
  baseline?: EventLogEntry;
  current?: EventLogEntry;
  baselineLength: number;
  currentLength: number;

  /**
   * One line for a report, not escaped
   */
  description: string;
};

/**
 * Event sequence of a test or step in the current run compared against the baseline
 */
export type SequenceComparison = {
  status: SequenceStatus;

  /**
   * Signature of the current run
   */
  current: string;

  /**
   * Most frequent signature of the baseline runs, the newest one on a tie
   */
  baseline: string;

  /**
   * Event log file of the current run
   */
  currentFile?: string | undefined;

  /**
   * Event log file of the newest baseline run with the baseline signature
   */
  baselineFile?: string | undefined;

  /**
   * Only when the sequence changed and both files could be read
   */
  firstDivergence?: SequenceDivergence | undefined;
};
