import {
  type BudgetEvaluation,
  Logger,
  formatBudgetSkip,
  formatBudgetViolation,
  formatGithubAnnotation,
} from '@test-metrics/core';
import {
  budgetSkipAnnotationTitle,
  budgetViolationAnnotationTitle,
} from './budget-log.consts';

/**
 * Write each violation and skipped rule as a GitHub Actions annotation, at the level its log line has
 *
 * @param evaluation violations and skipped rules
 * @param shouldFail whether the violations fail the run, which annotates them as errors instead of warnings
 */
function annotateBudgetEvaluation(evaluation: BudgetEvaluation, shouldFail: boolean): void {
  for (const violation of evaluation.violations) {
    Logger.raw(formatGithubAnnotation({
      level: shouldFail ? 'error' : 'warning',
      title: budgetViolationAnnotationTitle,
      message: formatBudgetViolation(violation),
    }));
  }

  for (const skip of evaluation.skipped) {
    Logger.raw(formatGithubAnnotation({level: 'notice', title: budgetSkipAnnotationTitle, message: formatBudgetSkip(skip)}));
  }
}

/**
 * Log the violations and the skipped rules of the budgets, then annotate them for GitHub Actions if asked to
 *
 * @param evaluation violations and skipped rules
 * @param shouldFail whether the violations fail the run, which logs them as errors
 * @param annotate whether to also write each violation and skipped rule as a GitHub Actions annotation, after the log lines
 */
export function logBudgetEvaluation(evaluation: BudgetEvaluation, shouldFail: boolean, annotate: boolean): void {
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

  if (annotate) {
    annotateBudgetEvaluation(evaluation, shouldFail);
  }
}
