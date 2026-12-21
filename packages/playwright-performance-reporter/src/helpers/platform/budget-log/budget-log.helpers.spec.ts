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

    logBudgetEvaluation(evaluation, true, false);

    expect(error).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('Budget violation'));
    expect(warning).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('No baseline was resolved'));
  });

  it('should log violations as warnings when they do not fail the run', () => {
    const error = vi.spyOn(Logger, 'error').mockImplementation(() => {});
    const warning = vi.spyOn(Logger, 'warning').mockImplementation(() => {});

    logBudgetEvaluation(evaluation, false, false);

    expect(error).not.toHaveBeenCalled();
    expect(warning).toHaveBeenCalledTimes(2);
  });

  it('should annotate violations as errors and skipped rules as notices when the violations fail the run', () => {
    vi.spyOn(Logger, 'error').mockImplementation(() => {});
    vi.spyOn(Logger, 'warning').mockImplementation(() => {});
    const raw = vi.spyOn(Logger, 'raw').mockImplementation(() => {});

    logBudgetEvaluation(evaluation, true, true);

    expect(raw.mock.calls).toStrictEqual([
      [String.raw`::error title=Budget violation::Budget violation: metric "usedJsHeapSize" = 2 > 1 (test: "test")`],
      [String.raw`::notice title=Budget skipped::Budget rule skipped: metric "usedJsHeapSize" relative to the baseline has no baseline under "unthrottled": No baseline was resolved (tests: "*")`],
    ]);
  });

  it('should annotate violations as warnings when they do not fail the run', () => {
    vi.spyOn(Logger, 'warning').mockImplementation(() => {});
    const raw = vi.spyOn(Logger, 'raw').mockImplementation(() => {});

    logBudgetEvaluation(evaluation, false, true);

    expect(raw.mock.calls[0]).toStrictEqual([
      String.raw`::warning title=Budget violation::Budget violation: metric "usedJsHeapSize" = 2 > 1 (test: "test")`,
    ]);
  });

  it('should write no annotation when annotations are off', () => {
    vi.spyOn(Logger, 'error').mockImplementation(() => {});
    vi.spyOn(Logger, 'warning').mockImplementation(() => {});
    const raw = vi.spyOn(Logger, 'raw').mockImplementation(() => {});

    logBudgetEvaluation(evaluation, true, false);

    expect(raw).not.toHaveBeenCalled();
  });

  it('should write the annotations after the log lines', () => {
    const error = vi.spyOn(Logger, 'error').mockImplementation(() => {});
    const warning = vi.spyOn(Logger, 'warning').mockImplementation(() => {});
    const raw = vi.spyOn(Logger, 'raw').mockImplementation(() => {});

    logBudgetEvaluation(evaluation, true, true);

    expect(raw).toHaveBeenCalledTimes(2);
    expect(Math.max(...error.mock.invocationCallOrder, ...warning.mock.invocationCallOrder)).toBeLessThan(Math.min(...raw.mock.invocationCallOrder));
  });
});
