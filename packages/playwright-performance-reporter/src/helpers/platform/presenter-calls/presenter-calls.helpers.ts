import {
  type BudgetEvaluation,
  type PresenterWriter,
  type ResultAccumulator,
  Logger,
} from '@test-metrics/core';
import {
  nativePresenters,
} from '@test-metrics/presenters';

/**
 * Presenters of the options, or a JSON chunk presenter into the working directory if none are configured
 *
 * @param configured presenters of the options
 */
export function presentersOf(configured: PresenterWriter[] | undefined): PresenterWriter[] {
  if (configured && configured.length > 0) {
    return configured;
  }

  return [
    new nativePresenters.jsonChunkPresenter({
      outputDir: './',
      outputFile: `performance-report-${Date.now()}.json`,
    }),
  ];
}

/**
 * Write a chunk to all presenters concurrently, a failing presenter doesn't stop the others
 *
 * @param presenters presenters of the reporter
 * @param content chunk of measured tests and steps
 */
export async function writeToPresenters(presenters: PresenterWriter[], content: ResultAccumulator): Promise<void> {
  await Promise.allSettled(presenters.map(async presenter => presenter.write(content)));
}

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
 * Pass the violations, the skipped and the unchecked rules of the budgets to the presenters that take them, a failing presenter doesn't stop the others
 *
 * @param presenters presenters of the reporter
 * @param evaluation violations, skipped and unchecked rules
 */
export async function notifyBudgetEvaluation(presenters: PresenterWriter[], evaluation: BudgetEvaluation): Promise<void> {
  await Promise.allSettled(presenters.map(async presenter => presenter.onBudgetViolations?.(evaluation.violations)));
  await Promise.allSettled(presenters.map(async presenter => presenter.onBudgetSkipped?.(evaluation.skipped)));
  await Promise.allSettled(presenters.map(async presenter => presenter.onBudgetUnchecked?.(evaluation.unchecked ?? [])));
}

/**
 * Close the presenters at the end of the run and delete their files if the report is not kept
 *
 * @param presenters presenters of the reporter
 * @param deleteReport whether the files are deleted after closing, e.g. as the run failed and `deleteOnFailure` is set
 * @returns whether every presenter closed without an error; if not, the files are kept to inspect them
 */
export async function finishPresenters(presenters: PresenterWriter[], deleteReport: boolean): Promise<boolean> {
  if (!await closePresenters(presenters)) {
    Logger.error('Error writing report');
    return false;
  }

  if (deleteReport) {
    await deleteFromPresenters(presenters);
    Logger.info('Test failed and file deleted');
  } else {
    Logger.info('Successfully closed presenters');
  }

  return true;
}
