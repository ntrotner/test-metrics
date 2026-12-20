import {
  type PresenterWriter,
} from '@test-metrics/core';
import {
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import {
  closePresenters,
  deleteFromPresenters,
  notifyBudgetEvaluation,
} from '.';

describe('presenter calls', () => {
  const presenterOf = (closed: Promise<boolean>): PresenterWriter => ({
    write: vi.fn<PresenterWriter['write']>(async () => true),
    close: vi.fn<PresenterWriter['close']>(async () => closed),
    delete: vi.fn<PresenterWriter['delete']>(async () => true),
  });

  describe('closePresenters', () => {
    it('should report whether every presenter closed', async () => {
      await expect(closePresenters([presenterOf(Promise.resolve(true)), presenterOf(Promise.resolve(false))])).resolves.toBe(true);
      await expect(closePresenters([presenterOf(Promise.resolve(true)), presenterOf(Promise.reject(new Error('disk full')))])).resolves.toBe(false);
    });
  });

  describe('deleteFromPresenters', () => {
    it('should delete the files of every presenter', async () => {
      const presenters = [presenterOf(Promise.resolve(true)), presenterOf(Promise.resolve(true))];

      await deleteFromPresenters(presenters);

      expect(presenters.map(presenter => vi.mocked(presenter.delete).mock.calls.length)).toStrictEqual([1, 1]);
    });
  });

  describe('notifyBudgetEvaluation', () => {
    it('should pass the violations and skipped rules to the presenters that take them', async () => {
      const onBudgetViolations = vi.fn<NonNullable<PresenterWriter['onBudgetViolations']>>(async () => {});
      const onBudgetSkipped = vi.fn<NonNullable<PresenterWriter['onBudgetSkipped']>>(async () => {
        throw new Error('presenter failed');
      });
      const evaluation = {violations: [], skipped: []};

      await notifyBudgetEvaluation([{...presenterOf(Promise.resolve(true)), onBudgetViolations, onBudgetSkipped}, presenterOf(Promise.resolve(true))], evaluation);

      expect(onBudgetViolations).toHaveBeenCalledExactlyOnceWith(evaluation.violations);
      expect(onBudgetSkipped).toHaveBeenCalledExactlyOnceWith(evaluation.skipped);
    });
  });
});
