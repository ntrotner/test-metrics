import {
  type ExcludedRun,
  type RunSummary,
} from '../../../comparison/comparison.interfaces';

/**
 * Result of reading a single history file
 */
export type LoadedRun = {run: RunSummary} | {excluded: ExcludedRun};
