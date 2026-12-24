import {
  type StateDiff,
  type StateMaskOptions,
  type StateSnapshot,
} from '../helpers/performance/diff-state/diff-state.interfaces';

/**
 * Where the baseline and the reports are written, and which paths are masked before either is
 */
export type StateComparisonPresenterOptions = {
  /**
   * Committed JSON baseline, created when missing
   */
  baselineFile: string;
  outputDir: string;
  /**
   * JSON report, the Markdown report is written next to it with the same stem and `.md`
   */
  outputFile: string;
  /**
   * Rewrite the baseline instead of comparing, like `UPDATE_STATE_BASELINE=1`
   */
  update?: boolean | undefined;
  /**
   * Log an error and mark the report as failed when a state differs from the baseline
   */
  failOnDiff?: boolean | undefined;
} & StateMaskOptions;

/**
 * Report of a state comparison, the entries without a difference are left out
 */
export type StateComparisonReport = {
  version: 1;
  failed: boolean;
  baselineCreated: boolean;
  baselineUpdated: boolean;
  /**
   * Structural reason why the baseline could not be used, never a value of it
   */
  baselineInvalid?: string | undefined;
  entries: Record<string, StateDiff>;
};

/**
 * State of a test or step as it was collected, before its entry key is known
 */
export type CollectedState = {
  caseId: string;
  stepId: string;
  name: string;
  snapshot: StateSnapshot;
};
