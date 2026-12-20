import {
  type BudgetEvaluation,
  Logger,
} from '@test-metrics/core';
import {
  afterEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import {
  logBudgetEvaluation,
} from '.';

describe('logBudgetEvaluation', () => {
  const evaluation: BudgetEvaluation = {
    violations: [{
      metric: 'usedJsHeapSize', name: 'test', actual: 2, limit: 1, direction: 'max',
    }],
    skipped: [{
      metric: 'usedJsHeapSize', namePattern: '*', relative: {max: 0.5}, condition: 'unthrottled', baselineRuns: 0, reason: 'No baseline was resolved',
    }],
  };

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should log violations as errors when they fail the run, and skipped rules as warnings', () => {
    const error = vi.spyOn(Logger, 'error').mockImplementation(() => {});
    const warning = vi.spyOn(Logger, 'warning').mockImplementation(() => {});

    logBudgetEvaluation(evaluation, true);

    expect(error).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('Budget violation'));
    expect(warning).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('No baseline was resolved'));
  });

  it('should log violations as warnings when they do not fail the run', () => {
    const error = vi.spyOn(Logger, 'error').mockImplementation(() => {});
    const warning = vi.spyOn(Logger, 'warning').mockImplementation(() => {});

    logBudgetEvaluation(evaluation, false);

    expect(error).not.toHaveBeenCalled();
    expect(warning).toHaveBeenCalledTimes(2);
  });
});
