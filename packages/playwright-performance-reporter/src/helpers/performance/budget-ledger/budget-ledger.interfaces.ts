import {
  type BudgetEvaluation,
} from '@test-metrics/core';

/**
 * Outcome of the budgets of a run
 */
export type BudgetVerdict = {
  evaluation: BudgetEvaluation;

  /**
   * Whether the budgets fail the run: a rule was violated and `onViolation` is `fail`, or a rule checked nothing and `onUnchecked` is `fail`
   */
  failsRun: boolean;
};
