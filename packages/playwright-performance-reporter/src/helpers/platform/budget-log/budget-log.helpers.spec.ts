import {
  type BudgetEvaluation,
  type BudgetUnchecked,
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
  githubActionsVariable,
} from './budget-log.consts';
import {
  logBudgetEvaluation,
  resolveBudgetAnnotation,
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

  const unchecked: BudgetUnchecked[] = [
    {
      metric: 'lcp', namePattern: 'Open', kind: 'unchecked', reason: 'no-match',
    },
    {
      metric: 'cls', namePattern: '*', kind: 'partly-unchecked', executions: 2, uncheckedExecutions: 1, identities: [{name: 'Open', testName: 'Test'}],
    },
  ];
  const uncheckedMessage = 'Budget rule unchecked: metric "lcp" of tests matching "Open": no measured test or step matched the pattern';
  const partlyUncheckedMessage = 'Budget rule partly unchecked: metric "cls" of tests matching "*": 1 of 2 execution(s) without a value (tests: "Test > Open")';

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should log violations as errors when they fail the run, and skipped rules as warnings', () => {
    const error = vi.spyOn(Logger, 'error').mockImplementation(() => {});
    const warning = vi.spyOn(Logger, 'warning').mockImplementation(() => {});

    logBudgetEvaluation(evaluation, {failViolations: true, failUnchecked: false}, false);

    expect(error).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('Budget violation'));
    expect(warning).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('No baseline was resolved'));
  });

  it('should log violations as warnings when they do not fail the run', () => {
    const error = vi.spyOn(Logger, 'error').mockImplementation(() => {});
    const warning = vi.spyOn(Logger, 'warning').mockImplementation(() => {});

    logBudgetEvaluation(evaluation, {failViolations: false, failUnchecked: false}, false);

    expect(error).not.toHaveBeenCalled();
    expect(warning).toHaveBeenCalledTimes(2);
  });

  it('should annotate violations as errors and skipped rules as notices when the violations fail the run', () => {
    vi.spyOn(Logger, 'error').mockImplementation(() => {});
    vi.spyOn(Logger, 'warning').mockImplementation(() => {});
    const raw = vi.spyOn(Logger, 'raw').mockImplementation(() => {});

    logBudgetEvaluation(evaluation, {failViolations: true, failUnchecked: false}, true);

    expect(raw.mock.calls).toStrictEqual([
      [String.raw`::error title=Budget violation::Budget violation: metric "usedJsHeapSize" = 2 > 1 (test: "test")`],
      [String.raw`::notice title=Budget skipped::Budget rule skipped: metric "usedJsHeapSize" relative to the baseline has no baseline under "unthrottled": No baseline was resolved (tests: "*")`],
    ]);
  });

  it('should annotate violations as warnings when they do not fail the run', () => {
    vi.spyOn(Logger, 'warning').mockImplementation(() => {});
    const raw = vi.spyOn(Logger, 'raw').mockImplementation(() => {});

    logBudgetEvaluation(evaluation, {failViolations: false, failUnchecked: false}, true);

    expect(raw.mock.calls[0]).toStrictEqual([
      String.raw`::warning title=Budget violation::Budget violation: metric "usedJsHeapSize" = 2 > 1 (test: "test")`,
    ]);
  });

  it('should warn about and annotate the unchecked and partly unchecked rules after the violations and skipped rules', () => {
    vi.spyOn(Logger, 'error').mockImplementation(() => {});
    const warning = vi.spyOn(Logger, 'warning').mockImplementation(() => {});
    const raw = vi.spyOn(Logger, 'raw').mockImplementation(() => {});
    const messages = [uncheckedMessage, partlyUncheckedMessage];

    logBudgetEvaluation({...evaluation, unchecked}, {failViolations: true, failUnchecked: false}, true);

    expect({warnings: warning.mock.calls.slice(1), annotations: raw.mock.calls.slice(2)}).toStrictEqual({
      warnings: messages.map(message => [message]),
      annotations: messages.map(message => [`::notice title=Budget not checked::${message}`]),
    });
  });

  it('should log and annotate unchecked rules as errors when they fail the run, but keep partly unchecked ones a warning', () => {
    const error = vi.spyOn(Logger, 'error').mockImplementation(() => {});
    const warning = vi.spyOn(Logger, 'warning').mockImplementation(() => {});
    const raw = vi.spyOn(Logger, 'raw').mockImplementation(() => {});

    logBudgetEvaluation({violations: [], skipped: [], unchecked}, {failViolations: false, failUnchecked: true}, true);

    expect({errors: error.mock.calls, warnings: warning.mock.calls, annotations: raw.mock.calls}).toStrictEqual({
      errors: [[uncheckedMessage]],
      warnings: [[partlyUncheckedMessage]],
      annotations: [[`::error title=Budget not checked::${uncheckedMessage}`], [`::notice title=Budget not checked::${partlyUncheckedMessage}`]],
    });
  });

  it('should write no annotation when annotations are off', () => {
    vi.spyOn(Logger, 'error').mockImplementation(() => {});
    vi.spyOn(Logger, 'warning').mockImplementation(() => {});
    const raw = vi.spyOn(Logger, 'raw').mockImplementation(() => {});

    logBudgetEvaluation(evaluation, {failViolations: true, failUnchecked: false}, false);

    expect(raw).not.toHaveBeenCalled();
  });

  it('should write no annotation when nothing was violated or skipped', () => {
    const raw = vi.spyOn(Logger, 'raw').mockImplementation(() => {});

    logBudgetEvaluation({violations: [], skipped: []}, {failViolations: true, failUnchecked: false}, true);

    expect(raw).not.toHaveBeenCalled();
  });

  it('should write the annotations after the log lines', () => {
    const error = vi.spyOn(Logger, 'error').mockImplementation(() => {});
    const warning = vi.spyOn(Logger, 'warning').mockImplementation(() => {});
    const raw = vi.spyOn(Logger, 'raw').mockImplementation(() => {});

    logBudgetEvaluation(evaluation, {failViolations: true, failUnchecked: false}, true);

    expect(raw).toHaveBeenCalledTimes(2);
    expect(Math.max(...error.mock.invocationCallOrder, ...warning.mock.invocationCallOrder)).toBeLessThan(Math.min(...raw.mock.invocationCallOrder));
  });
});

describe('resolveBudgetAnnotation', () => {
  it.each<[string, 'auto' | false | undefined, string | undefined, boolean]>([
    ['the default on GitHub Actions', undefined, 'true', true],
    ['auto on GitHub Actions', 'auto', 'true', true],
    ['auto without GITHUB_ACTIONS', 'auto', undefined, false],
    ['auto with GITHUB_ACTIONS false', 'auto', 'false', false],
    ['auto with GITHUB_ACTIONS in upper case', 'auto', 'TRUE', false],
    ['false on GitHub Actions', false, 'true', false],
  ])('should resolve %s', (_, annotate, githubActions, expected) => {
    expect(resolveBudgetAnnotation(annotate, {[githubActionsVariable]: githubActions})).toStrictEqual(expected);
  });
});
