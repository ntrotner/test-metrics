import {
  type BudgetEvaluation,
  type PresenterWriter,
} from '@test-metrics/core';

/**
 * Close all presenters
 *
 * @param presenters presenters of the reporter
 * @returns whether every presenter closed without an error
 */
export async function closePresenters(presenters: PresenterWriter[]): Promise<boolean> {
  const status = await Promise.allSettled(presenters.map(async presenter => presenter.close()));
  return status.every(result => result.status === 'fulfilled');
}

/**
 * Delete the files of all presenters
 *
 * @param presenters presenters of the reporter
 */
export async function deleteFromPresenters(presenters: PresenterWriter[]): Promise<void> {
  await Promise.allSettled(presenters.map(async presenter => presenter.delete()));
}

/**
 * Pass the violations and the skipped rules of the budgets to the presenters that take them, a failing presenter doesn't stop the others
 *
 * @param presenters presenters of the reporter
 * @param evaluation violations and skipped rules
 */
export async function notifyBudgetEvaluation(presenters: PresenterWriter[], evaluation: BudgetEvaluation): Promise<void> {
  await Promise.allSettled(presenters.map(async presenter => presenter.onBudgetViolations?.(evaluation.violations)));
  await Promise.allSettled(presenters.map(async presenter => presenter.onBudgetSkipped?.(evaluation.skipped)));
}
