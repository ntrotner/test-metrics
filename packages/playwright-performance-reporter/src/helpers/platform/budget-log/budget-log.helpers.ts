import {
  type BudgetEvaluation,
  type BudgetOptions,
  Logger,
  formatBudgetSkip,
  formatBudgetUnchecked,
  formatBudgetViolation,
  formatGithubAnnotation,
} from '@test-metrics/core';
import {
  budgetSkipAnnotationTitle,
  budgetUncheckedAnnotationTitle,
  budgetViolationAnnotationTitle,
  githubActionsValue,
  githubActionsVariable,
} from './budget-log.consts';

/**
 * Whether to annotate the budgets for GitHub Actions: 'auto', the default, only on a GitHub Actions run
 *
 * @param annotate the annotate option of the budgets
 * @param environment the environment variables of the process, read for GITHUB_ACTIONS
 */
export function resolveBudgetAnnotation(annotate: BudgetOptions['annotate'], environment: Readonly<Record<string, string | undefined>>): boolean {
  if (annotate === false) {
    return false;
  }

  return environment[githubActionsVariable] === githubActionsValue;
}

/**
 * Write each violation, skipped and unchecked rule as a GitHub Actions annotation, at the level its log line has
 *
 * @param evaluation violations, skipped and unchecked rules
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

  for (const unchecked of evaluation.unchecked ?? []) {
    Logger.raw(formatGithubAnnotation({level: 'notice', title: budgetUncheckedAnnotationTitle, message: formatBudgetUnchecked(unchecked)}));
  }
}

/**
 * Log the violations, the skipped and the unchecked rules of the budgets, then annotate them for GitHub Actions if asked to
 *
 * @param evaluation violations, skipped and unchecked rules
 * @param shouldFail whether the violations fail the run, which logs them as errors
 * @param annotate whether to also write each violation, skipped and unchecked rule as a GitHub Actions annotation, after the log lines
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

  for (const unchecked of evaluation.unchecked ?? []) {
    Logger.warning(formatBudgetUnchecked(unchecked));
  }

  if (annotate) {
    annotateBudgetEvaluation(evaluation, shouldFail);
  }
}
