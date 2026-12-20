import {
  type BudgetEvaluation,
  Logger,
  formatBudgetSkip,
  formatBudgetViolation,
} from '@test-metrics/core';

/**
 * Log the violations and the skipped rules of the budgets
 *
 * @param evaluation violations and skipped rules
 * @param shouldFail whether the violations fail the run, which logs them as errors
 */
export function logBudgetEvaluation(evaluation: BudgetEvaluation, shouldFail: boolean): void {
  for (const violation of evaluation.violations) {
    if (shouldFail) {
      Logger.error(formatBudgetViolation(violation));
    } else {
      Logger.warning(formatBudgetViolation(violation));
    }
  }

  for (const skip of evaluation.skipped) {
    Logger.warning(formatBudgetSkip(skip));
  }
}
