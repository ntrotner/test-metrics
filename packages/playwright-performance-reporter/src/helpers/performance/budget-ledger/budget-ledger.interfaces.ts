import {
  type BudgetEvaluation,
} from '@test-metrics/core';

/**
 * Outcome of the budgets of a run
 */
export type BudgetVerdict = {
  evaluation: BudgetEvaluation;

  /**
   * Whether the violations fail the run, as `onViolation` is `fail` and a rule was violated
   */
  failsRun: boolean;
};
