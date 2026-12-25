import {
  type BudgetUnchecked,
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
  finishPresenters,
  notifyBudgetEvaluation,
  presentersOf,
  writeToPresenters,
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

    it.each<{title: string; unchecked: BudgetUnchecked[]}>([
      {title: 'an empty list when every rule was checked', unchecked: []},
      {
        title: 'the unchecked rules', unchecked: [{
          kind: 'unchecked', reason: 'never-measured', metric: 'JSHeapUsedSize', namePattern: '*',
        }],
      },
    ])('should pass $title to the presenters that take them, although one throws', async ({unchecked}) => {
      const calls: unknown[] = [];
      const failing: PresenterWriter = {
        ...presenterOf(Promise.resolve(true)),
        async onBudgetUnchecked() {
          throw new Error('presenter failed');
        },
      };
      const working: PresenterWriter = {
        ...presenterOf(Promise.resolve(true)),
        async onBudgetUnchecked(received) {
          calls.push(received);
        },
      };

      await notifyBudgetEvaluation([failing, presenterOf(Promise.resolve(true)), working], {violations: [], skipped: [], unchecked});

      expect(calls).toStrictEqual([unchecked]);
    });
  });

  describe('presentersOf', () => {
    it('should keep the configured presenters', () => {
      const presenters = [presenterOf(Promise.resolve(true))];

      expect(presentersOf(presenters)).toBe(presenters);
    });
  });

  describe('writeToPresenters', () => {
    it('should write the chunk to every presenter when one fails', async () => {
      const failing = presenterOf(Promise.resolve(true));
      vi.mocked(failing.write).mockRejectedValue(new Error('disk full'));
      const working = presenterOf(Promise.resolve(true));
      const content = {test: {}};

      await writeToPresenters([failing, working], content);

      expect(vi.mocked(working.write).mock.calls).toStrictEqual([[content]]);
    });
  });

  describe('finishPresenters', () => {
    it('should close and delete the files when the report is not kept', async () => {
      const presenters = [presenterOf(Promise.resolve(true))];

      const closed = await finishPresenters(presenters, true);

      expect({closed, deleted: vi.mocked(presenters[0]!.delete).mock.calls.length}).toStrictEqual({closed: true, deleted: 1});
    });

    it('should keep the files when a presenter fails to close', async () => {
      const presenters = [presenterOf(Promise.reject(new Error('disk full')))];

      const closed = await finishPresenters(presenters, true);

      expect({closed, deleted: vi.mocked(presenters[0]!.delete).mock.calls.length}).toStrictEqual({closed: false, deleted: 0});
    });
  });
});
