import {
  type ComparisonReport,
  type MetricKind,
  type RunSummary,
} from '../../../comparison/comparison.interfaces';

/**
 * Thresholds to decide if a change is significant
 */
export type ComparisonSettings = Pick<ComparisonReport['settings'], 'minBaselineRuns' | 'relativeThreshold' | 'zScoreThreshold' | 'comparedMetrics'>;

/**
 * Runs and thresholds of a comparison
 */
export type ComparisonContext = {
  recent: RunSummary[];
  baseline: RunSummary[];
  settings: ComparisonSettings;
};

/**
 * Metric of an entity to compare, with the kind it is summarized by
 */
export type ComparedMetric = {
  metric: string;
  kind: MetricKind;
};
