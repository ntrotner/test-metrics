import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  type BudgetExecution,
  type BudgetUnchecked,
} from '../../../types';
import {
  formatBudgetUnchecked,
  uncheckedBudgetRules,
} from '.';

const execution = (name: string, ...metrics: BudgetExecution['metrics']): BudgetExecution => ({name, testName: 'Test', metrics});

describe('budget coverage', () => {
  describe('uncheckedBudgetRules', () => {
    it.each<[string, BudgetExecution[], BudgetUnchecked['reason']]>([
      ['nothing was measured', [], 'no-match'],
      ['no name matches the pattern', [execution('Close', {lcp: 1})], 'no-match'],
      ['no matching execution has the metric', [execution('Open', {cls: 1}), execution('Close', {lcp: 1})], 'never-measured'],
      ['the matching execution has no metrics', [execution('Open')], 'never-measured'],
      ['every value is no finite number', [execution('Open', {lcp: 'h2'}, {lcp: Number.NaN}), execution('Open', {lcp: Infinity})], 'non-numeric'],
    ])('should report a rule when %s', (_, executions, reason) => {
      expect(uncheckedBudgetRules(executions, [{metric: 'lcp', max: 1, namePattern: 'Open*'}])).toStrictEqual([
        {
          metric: 'lcp', namePattern: 'Open*', aggregate: undefined, kind: 'unchecked', reason,
        },
      ]);
    });

    it('should not mistake an inherited property for a measured metric', () => {
      expect(uncheckedBudgetRules([execution('Open', {lcp: 1})], [{metric: 'constructor', max: 1}])).toMatchObject([{reason: 'never-measured'}]);
    });

    it.each<[string, BudgetExecution[]]>([
      ['one of the observers of an execution measured it', [execution('Open', {cls: 1}, {lcp: 0})]],
      ['one of several executions measured it', [execution('Open'), execution('Open', {lcp: 'h2'}), execution('Open', {lcp: 2})]],
    ])('should not report a rule when %s', (_, executions) => {
      expect(uncheckedBudgetRules(executions, [{metric: 'lcp', max: 1}])).toStrictEqual([]);
    });

    it('should not report a relative rule that has values, as a missing baseline is a skip', () => {
      expect(uncheckedBudgetRules([execution('Open', {lcp: 1})], [{metric: 'lcp', relative: {max: 0.1}}])).toStrictEqual([]);
    });

    it('should report one entry per unchecked rule in the order of the rules', () => {
      const unchecked = uncheckedBudgetRules([execution('Open', {lcp: 1})], [
        {metric: 'cls', max: 1, aggregate: 'median'},
        {metric: 'lcp', max: 1},
        {metric: 'lcp', max: 1, namePattern: 'Close'},
      ]);

      expect(unchecked).toStrictEqual([
        {
          metric: 'cls', namePattern: '*', aggregate: 'median', kind: 'unchecked', reason: 'never-measured',
        },
        {
          metric: 'lcp', namePattern: 'Close', aggregate: undefined, kind: 'unchecked', reason: 'no-match',
        },
      ]);
    });
  });

  describe('formatBudgetUnchecked', () => {
    it.each<[Pick<BudgetUnchecked, 'reason' | 'aggregate'>, string]>([
      [{reason: 'no-match'}, 'Budget rule unchecked: metric "lcp" of tests matching "Open*": no measured test or step matched the pattern'],
      [{reason: 'never-measured', aggregate: 'each'}, 'Budget rule unchecked: metric "lcp" of tests matching "Open*": the matching tests and steps never measured it'],
      [{reason: 'non-numeric', aggregate: 'p95'}, 'Budget rule unchecked: metric "lcp" p95 of tests matching "Open*": every measured value was non-numeric'],
    ])('should describe %o', (details, message) => {
      expect(formatBudgetUnchecked({
        metric: 'lcp', namePattern: 'Open*', kind: 'unchecked', ...details,
      })).toBe(message);
    });
  });
});
