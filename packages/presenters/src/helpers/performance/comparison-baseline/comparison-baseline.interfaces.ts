import {
  type ComparisonReport,
} from '../../../comparison/comparison.interfaces';

/**
 * Amount of runs a baseline is based on
 */
export type BaselineSettings = Pick<ComparisonReport['settings'], 'baselineWindow' | 'minBaselineRuns'>;
