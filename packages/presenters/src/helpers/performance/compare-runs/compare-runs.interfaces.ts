import {
  type ComparisonReport,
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
