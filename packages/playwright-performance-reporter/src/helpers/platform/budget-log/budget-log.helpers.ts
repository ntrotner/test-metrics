import {
  type BudgetEvaluation,
  type BudgetOptions,
  type BudgetUnchecked,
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
import {
  type BudgetFailure,
} from './budget-log.interfaces';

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
 * Whether an unchecked rule is an error, as it fails the run: a partly unchecked one never is
 *
 * @param unchecked rule that checked nothing or only part of the executions
 * @param failure what fails the run
 */
function isUncheckedError(unchecked: BudgetUnchecked, failure: BudgetFailure): boolean {
  return failure.failUnchecked && unchecked.kind === 'unchecked';
}

/**
 * Write each violation, skipped and unchecked rule as a GitHub Actions annotation, at the level its log line has
 *
 * @param evaluation violations, skipped and unchecked rules
 * @param failure what fails the run, which is annotated as an error
 */
function annotateBudgetEvaluation(evaluation: BudgetEvaluation, failure: BudgetFailure): void {
  for (const violation of evaluation.violations) {
    Logger.raw(formatGithubAnnotation({
      level: failure.failViolations ? 'error' : 'warning',
      title: budgetViolationAnnotationTitle,
      message: formatBudgetViolation(violation),
    }));
  }

  for (const skip of evaluation.skipped) {
    Logger.raw(formatGithubAnnotation({level: 'notice', title: budgetSkipAnnotationTitle, message: formatBudgetSkip(skip)}));
  }

  for (const unchecked of evaluation.unchecked ?? []) {
    Logger.raw(formatGithubAnnotation({
      level: isUncheckedError(unchecked, failure) ? 'error' : 'notice',
      title: budgetUncheckedAnnotationTitle,
      message: formatBudgetUnchecked(unchecked),
    }));
  }
}

/**
 * Log the violations, the skipped and the unchecked rules of the budgets, then annotate them for GitHub Actions if asked to
 *
 * @param evaluation violations, skipped and unchecked rules
 * @param failure what fails the run, which is logged as an error instead of a warning
 * @param annotate whether to also write each violation, skipped and unchecked rule as a GitHub Actions annotation, after the log lines
 */
export function logBudgetEvaluation(evaluation: BudgetEvaluation, failure: BudgetFailure, annotate: boolean): void {
  for (const violation of evaluation.violations) {
    if (failure.failViolations) {
      Logger.error(formatBudgetViolation(violation));
    } else {
      Logger.warning(formatBudgetViolation(violation));
    }
  }

  for (const skip of evaluation.skipped) {
    Logger.warning(formatBudgetSkip(skip));
  }

  for (const unchecked of evaluation.unchecked ?? []) {
    if (isUncheckedError(unchecked, failure)) {
      Logger.error(formatBudgetUnchecked(unchecked));
    } else {
      Logger.warning(formatBudgetUnchecked(unchecked));
    }
  }

  if (annotate) {
    annotateBudgetEvaluation(evaluation, failure);
  }
}
