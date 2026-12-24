import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type MockInstance,
  vi,
} from 'vitest';
import {
  type BudgetRule,
  type BudgetRuleResolution,
  type BudgetSample,
} from '../../../types';
import {
  Logger,
} from '../../platform/logger';
import {
  aggregateValues,
  evaluateBudgetRules,
  evaluateBudgets,
  formatBudgetSkip,
  formatBudgetViolation,
  formatGithubAnnotation,
  globToRegExp,
  isRelativeBudgetRule,
  validateBudgetRules,
} from '.';

describe('Budget helpers', () => {
  let warningSpy: MockInstance;

  beforeEach(() => {
    warningSpy = vi.spyOn(Logger, 'warning').mockImplementation(() => {});
  });

  afterEach(() => {
    warningSpy.mockRestore();
  });

  describe('globToRegExp', () => {
    it('should match anything with *', () => {
      expect(globToRegExp('*').test('')).toBe(true);
      expect(globToRegExp('*').test(' > chromium > profile.spec.ts > Profile')).toBe(true);
    });

    it('should match substrings of the title path', () => {
      expect(globToRegExp('*Profile*').test(' > chromium > profile.spec.ts > Profile')).toBe(true);
      expect(globToRegExp('*Profile*').test(' > chromium > checkout.spec.ts > Checkout')).toBe(false);
    });

    it('should match a single character with ?', () => {
      expect(globToRegExp('a?c').test('abc')).toBe(true);
      expect(globToRegExp('a?c').test('ac')).toBe(false);
    });

    it('should match literally without wildcards', () => {
      expect(globToRegExp('Profile').test('Profile')).toBe(true);
      expect(globToRegExp('Profile').test('My Profile')).toBe(false);
    });

    it('should escape regex specials', () => {
      expect(globToRegExp('a.b (c) [d] +$').test('a.b (c) [d] +$')).toBe(true);
      expect(globToRegExp('a.b').test('axb')).toBe(false);
    });
  });

  describe('validateBudgetRules', () => {
    it('should accept valid rules', () => {
      expect(() => {
        validateBudgetRules([{metric: 'a', max: 1}, {metric: 'b', min: 1}, {metric: 'c', min: 1, max: 1}]);
      }).not.toThrow();
    });

    it.each<[string, BudgetRule, string]>([
      ['missing bounds', {metric: 'a'}, 'at least one of "max" or "min" is required'],
      ['max less than min', {metric: 'a', min: 2, max: 1}, '"max" must not be less than "min"'],
      ['empty metric', {metric: ' ', max: 1}, '"metric" must be a non-empty string'],
      ['NaN bound', {metric: 'a', max: Number.NaN}, '"max" and "min" must be finite numbers'],
      ['infinite bound', {metric: 'a', min: Number.POSITIVE_INFINITY}, '"max" and "min" must be finite numbers'],
    ])('should throw on %s', (_, rule, message) => {
      expect(() => {
        validateBudgetRules([rule]);
      }).toThrow(message);
    });

    it('should accept valid relative rules', () => {
      expect(() => {
        validateBudgetRules([
          {metric: 'a', relative: {max: 0.1}},
          {metric: 'b', relative: {min: 0}},
          {metric: 'c', relative: {max: 2, min: 0.5}, aggregate: 'p95'},
        ]);
      }).not.toThrow();
    });

    it.each<[string, BudgetRule, string]>([
      ['missing relative bounds', {metric: 'a', relative: {}}, '"relative" requires at least one of "max" or "min"'],
      ['negative relative bound', {metric: 'a', relative: {max: -0.1}}, '"relative.max" and "relative.min" must be finite, non-negative fractions'],
      ['NaN relative bound', {metric: 'a', relative: {min: Number.NaN}}, '"relative.max" and "relative.min" must be finite, non-negative fractions'],
      ['infinite relative bound', {metric: 'a', relative: {max: Number.POSITIVE_INFINITY}}, '"relative.max" and "relative.min" must be finite, non-negative fractions'],
    ])('should throw on %s', (_, rule, message) => {
      expect(() => {
        validateBudgetRules([rule]);
      }).toThrow(message);
    });

    it('should throw on a relative bound that is no object', () => {
      expect(() => {
        // @ts-expect-error -- relative bounds that are no object are rejected at runtime
        validateBudgetRules([{metric: 'a', relative: 0.1}]);
      }).toThrow('"relative" must be an object with "max" and/or "min"');
    });

    it('should throw on static and relative bounds in one rule', () => {
      expect(() => {
        // @ts-expect-error -- static and relative bounds are separate rules, which is also rejected at runtime
        validateBudgetRules([{metric: 'a', max: 1, relative: {max: 0.1}}]);
      }).toThrow('static "max"/"min" and "relative" are separate rules');
    });

    it('should throw if rules are not an array', () => {
      expect(() => {
        // @ts-expect-error -- rules that are not an array are rejected at runtime
        validateBudgetRules(undefined);
      }).toThrow('"rules" must be an array');
    });
  });

  describe('evaluateBudgets', () => {
    it('should report a violated max', () => {
      const violations = evaluateBudgets([{name: 'X', metric: {lcp: 3000}}], [{metric: 'lcp', max: 2500}]);

      expect(violations).toStrictEqual([{
        metric: 'lcp', name: 'X', actual: 3000, limit: 2500, direction: 'max', unit: 'count',
      }]);
    });

    it('should report a violated min', () => {
      const violations = evaluateBudgets([{name: 'X', metric: {lcp: 50}}], [{metric: 'lcp', min: 100}]);

      expect(violations).toStrictEqual([expect.objectContaining({actual: 50, limit: 100, direction: 'min'})]);
    });

    it('should evaluate a closed interval', () => {
      const rules: BudgetRule[] = [{metric: 'value', min: 100, max: 200}];

      expect(evaluateBudgets([{name: 'X', metric: {value: 50}}], rules)).toHaveLength(1);
      expect(evaluateBudgets([{name: 'X', metric: {value: 250}}], rules)).toHaveLength(1);
      expect(evaluateBudgets([{name: 'X', metric: {value: 150}}], rules)).toHaveLength(0);
    });

    it('should scope rules by namePattern', () => {
      const samples: BudgetSample[] = [
        {name: ' > chromium > Profile', metric: {value: 10}},
        {name: ' > chromium > Checkout', metric: {value: 10}},
      ];
      const violations = evaluateBudgets(samples, [{metric: 'value', max: 5, namePattern: '*Profile*'}]);

      expect(violations).toStrictEqual([expect.objectContaining({name: ' > chromium > Profile'})]);
    });

    it('should report only the samples that violate', () => {
      const samples: BudgetSample[] = [
        {name: 'X', metric: {value: 1}},
        {name: 'Y', metric: {value: 10}},
        {name: 'Z', metric: {value: 2}},
      ];

      expect(evaluateBudgets(samples, [{metric: 'value', max: 5}])).toStrictEqual([expect.objectContaining({name: 'Y', actual: 10})]);
    });

    it('should warn without violation if the metric was never measured', () => {
      const violations = evaluateBudgets([{name: 'X', metric: {other: 1}}], [{metric: 'value', max: 5}]);

      expect(violations).toHaveLength(0);
      expect(warningSpy).toHaveBeenCalledWith(expect.stringContaining('never measured'));
    });

    it('should skip non-numeric values', () => {
      const violations = evaluateBudgets([{name: 'X', metric: {nextHopProtocol: 'h2'}}], [{metric: 'nextHopProtocol', max: 5}]);

      expect(violations).toHaveLength(0);
      expect(warningSpy).toHaveBeenCalledWith(expect.stringContaining('non-numeric'), 'X');
    });

    it('should skip the string metrics of the store actions instead of throwing', () => {
      // eslint-disable-next-line @typescript-eslint/naming-convention -- metric names of the store actions observer
      const samples: BudgetSample[] = [{name: 'X', metric: {'storeActions:sequence': 'load,save', 'storeActions:count': 2}}];

      expect(evaluateBudgets(samples, [{metric: 'storeActions:sequence', max: 1}, {metric: 'storeActions:count', max: 1}]).map(violation => violation.metric))
        .toStrictEqual(['storeActions:count']);
    });

    it('should skip non-finite values', () => {
      const samples: BudgetSample[] = [
        {name: 'X', metric: {value: Number.NaN}},
        {name: 'Y', metric: {value: Number.POSITIVE_INFINITY}},
      ];

      expect(evaluateBudgets(samples, [{metric: 'value', max: 5}])).toHaveLength(0);
    });

    it('should annotate the unit of known metrics', () => {
      const violations = evaluateBudgets([{name: 'X', metric: {largestContentfulPaint: 3000}}], [{metric: 'largestContentfulPaint', max: 2500}]);

      expect(violations[0]?.unit).toStrictEqual('ms');
    });
  });

  describe('formatBudgetViolation', () => {
    it('should describe max and min violations', () => {
      expect(formatBudgetViolation({
        metric: 'largestContentfulPaint', name: ' > Profile', actual: 3120.5, limit: 2500, direction: 'max', unit: 'ms',
      })).toStrictEqual('Budget violation: metric "largestContentfulPaint" = 3120.5 > 2500 (ms) (test: " > Profile")');
      expect(formatBudgetViolation({
        metric: 'value', name: 'X', actual: 1, limit: 2, direction: 'min',
      })).toStrictEqual('Budget violation: metric "value" = 1 < 2 (test: "X")');
    });
  });

  describe('aggregate', () => {
    const samples: BudgetSample[] = [
      {name: 'Open', testName: 'Profile', metric: {lcp: 2000}},
      {name: 'Open', testName: 'Profile', metric: {lcp: 2100}},
      {name: 'Open', testName: 'Profile', metric: {lcp: 9000}},
      // Same step title in another test
      {name: 'Open', testName: 'Settings', metric: {lcp: 3000}},
    ];

    it('should check every execution by default', () => {
      expect(evaluateBudgets(samples, [{metric: 'lcp', max: 2500}]).map(violation => violation.actual)).toStrictEqual([9000, 3000]);
    });

    it('should check the aggregate of the executions of each test and step', () => {
      expect(evaluateBudgets(samples, [{metric: 'lcp', max: 2500, aggregate: 'median'}])).toStrictEqual([{
        metric: 'lcp', name: 'Open', actual: 3000, limit: 2500, direction: 'max', unit: 'count', aggregate: 'median', executions: 1,
      }]);
      expect({
        min: evaluateBudgets(samples, [{metric: 'lcp', min: 2050, aggregate: 'min'}]).map(violation => [violation.actual, violation.executions]),
        max: evaluateBudgets(samples, [{metric: 'lcp', max: 8000, aggregate: 'max'}]).map(violation => violation.actual),
        mean: evaluateBudgets(samples, [{metric: 'lcp', max: 4000, aggregate: 'mean'}]).map(violation => violation.actual),
        p95: evaluateBudgets(samples, [{metric: 'lcp', max: 8000, aggregate: 'p95'}]).map(violation => violation.actual),
        p75: evaluateBudgets(samples, [{metric: 'lcp', max: 5000, aggregate: 'p75'}]).map(violation => violation.actual),
      }).toStrictEqual({
        min: [[2000, 3]], max: [9000], mean: [4366.666_666_666_667], p95: [8310], p75: [5550],
      });
    });

    it.each([
      ['p0', 2000],
      ['p50', 2100],
      ['p90', 7620],
      ['p99.5', 8931],
      ['p100', 9000],
    ] as const)('should check the configured percentile %s', (aggregate, actual) => {
      expect(() => {
        validateBudgetRules([{metric: 'lcp', max: 1, aggregate}]);
      }).not.toThrow();
      expect(evaluateBudgets(samples, [{metric: 'lcp', max: 1999, aggregate}]).map(violation => [violation.actual, violation.aggregate])).toStrictEqual([[actual, aggregate], [3000, aggregate]]);
    });

    it.each(['p101', 'p-5', 'p1e2', 'p0x10'] as const)('should throw on the unknown aggregate %s', aggregate => {
      expect(() => {
        validateBudgetRules([{metric: 'lcp', max: 1, aggregate}]);
      }).toThrow('"aggregate" must be one of each, median, mean, min, max or a percentile from p0 to p100, e.g. p95');
    });

    it('should throw on an aggregate that is no percentile from p0 to p100 when not validated', () => {
      expect(() => aggregateValues([1], 'p101')).toThrow('Invalid aggregate "p101"');
    });

    it('should describe an aggregated violation', () => {
      expect(formatBudgetViolation({
        metric: 'lcp', name: 'Open', actual: 3000, limit: 2500, direction: 'max', aggregate: 'median', executions: 3,
      })).toStrictEqual('Budget violation: metric "lcp" median of 3 execution(s) = 3000 > 2500 (test: "Open")');
    });
  });
  describe('isRelativeBudgetRule', () => {
    it('should recognize a rule with relative limits', () => {
      expect(isRelativeBudgetRule({metric: 'lcp', relative: {max: 0.2}})).toBe(true);
      expect(isRelativeBudgetRule({
        metric: 'lcp', namePattern: 'Open', relative: {min: -0.1}, aggregate: 'p95',
      })).toBe(true);
    });

    it('should not recognize a rule with fixed limits', () => {
      expect(isRelativeBudgetRule({metric: 'lcp', max: 2500})).toBe(false);
      expect(isRelativeBudgetRule({metric: 'lcp', min: 1, aggregate: 'median'})).toBe(false);
    });
  });

  describe('aggregateValues', () => {
    it.each([
      ['median', 3],
      ['mean', 4],
      ['min', 1],
      ['max', 9],
      ['p25', 2],
    ] as const)('should condense the values by %s', (aggregate, expected) => {
      expect(aggregateValues([9, 1, 3, 2, 5], aggregate)).toBe(expected);
    });

    it('should treat an inherited property as no named aggregate', () => {
      // @ts-expect-error -- an inherited property of the aggregators, which is no aggregate
      expect(() => aggregateValues([1], 'toString')).toThrow('Invalid aggregate "toString"');
    });
  });

  describe('relative rules', () => {
    const samples: BudgetSample[] = [
      {name: 'Open', testName: 'Profile', metric: {lcp: 2000}},
      {name: 'Open', testName: 'Profile', metric: {lcp: 2400}},
      {name: 'Save', testName: 'Profile', metric: {lcp: 900}},
      // Same step title in another test
      {name: 'Open', testName: 'Settings', metric: {lcp: 3000}},
    ];
    const resolved = (baselines: BudgetRuleResolution['baselines']): BudgetRuleResolution => ({condition: 'unthrottled', minBaselineRuns: 3, baselines});

    it('should check every execution against the baseline of its test or step', () => {
      const rules: BudgetRule[] = [{metric: 'lcp', relative: {max: 0.1}}];
      const {violations, skipped} = evaluateBudgetRules(samples, rules, [resolved([
        {identity: {name: 'Open', testName: 'Profile'}, value: 2000, runs: 5},
        {identity: {name: 'Save', testName: 'Profile'}, value: 1000, runs: 4},
        {identity: {name: 'Open', testName: 'Settings'}, value: undefined, runs: 2},
      ])]);

      expect(violations).toStrictEqual([{
        metric: 'lcp',
        name: 'Open',
        actual: 2400,
        limit: 2200,
        direction: 'max',
        unit: 'count',
        relative: {
          baseline: 2000, allowed: 0.1, change: 0.2, condition: 'unthrottled', baselineRuns: 5,
        },
      }]);
      expect(skipped).toStrictEqual([{
        metric: 'lcp',
        namePattern: '*',
        aggregate: undefined,
        relative: {max: 0.1},
        name: 'Open',
        testName: 'Settings',
        condition: 'unthrottled',
        baselineRuns: 2,
        minBaselineRuns: 3,
        reason: undefined,
      }]);
    });

    it('should skip a test or step the resolution does not know', () => {
      const {violations, skipped} = evaluateBudgetRules(samples, [{metric: 'lcp', relative: {max: 0.1}, namePattern: 'Save'}], [resolved([])]);

      expect(violations).toStrictEqual([]);
      expect(skipped).toStrictEqual([expect.objectContaining({name: 'Save', testName: 'Profile', baselineRuns: 0})]);
    });

    it('should check both relative bounds', () => {
      const rules: BudgetRule[] = [{metric: 'lcp', relative: {max: 0.5, min: 0.25}, aggregate: 'max'}];
      const check = (value: number) => evaluateBudgetRules(samples, rules, [resolved([{value, runs: 3}])]).violations
        .map(violation => [violation.name, violation.direction, violation.limit, violation.actual]);

      // Limits 3000 and 1500
      expect(check(2000)).toStrictEqual([['Save', 'min', 1500, 900]]);
      // Limits 1500 and 750
      expect(check(1000)).toStrictEqual([['Open', 'max', 1500, 2400], ['Open', 'max', 1500, 3000]]);
    });

    it.each<[BudgetRule['aggregate'], number]>([
      ['median', 2200],
      ['mean', 2200],
      ['min', 2000],
      ['max', 2400],
      ['p90', 2360],
    ])('should check the %s of the executions against the baseline of the rule', (aggregate, actual) => {
      const {violations} = evaluateBudgetRules(samples, [{
        metric: 'lcp', relative: {max: 0}, aggregate, namePattern: 'Open',
      }], [resolved([{value: 1000, runs: 3}])]);

      expect(violations.map(violation => [violation.actual, violation.aggregate, violation.executions, violation.relative?.baseline])).toStrictEqual([
        [actual, aggregate, 2, 1000],
        [3000, aggregate, 1, 1000],
      ]);
    });

    it('should skip the whole rule without a baseline of the rule', () => {
      const {violations, skipped} = evaluateBudgetRules(samples, [{metric: 'lcp', relative: {min: 0.1}, aggregate: 'median'}], [resolved([{value: undefined, runs: 1}])]);

      expect(violations).toStrictEqual([]);
      expect(skipped).toStrictEqual([{
        metric: 'lcp', namePattern: '*', aggregate: 'median', relative: {min: 0.1}, name: undefined, testName: undefined,
        condition: 'unthrottled', baselineRuns: 1, minBaselineRuns: 3, reason: undefined,
      }]);
    });

    it('should skip relative rules without a resolution and still check static rules', () => {
      const {violations, skipped} = evaluateBudgetRules(samples, [{metric: 'lcp', relative: {max: 0.1}, aggregate: 'max'}, {metric: 'lcp', max: 2900}], []);

      expect(violations).toStrictEqual([expect.objectContaining({actual: 3000, limit: 2900})]);
      expect(skipped).toStrictEqual([expect.objectContaining({metric: 'lcp', baselineRuns: 0, reason: 'No baseline was resolved'})]);
      expect(evaluateBudgets(samples, [{metric: 'lcp', relative: {max: 0.1}}])).toStrictEqual([]);
    });

    it('should warn without skip if the metric was never measured', () => {
      const {skipped} = evaluateBudgetRules(samples, [{metric: 'cls', relative: {max: 0.1}}], [resolved([])]);

      expect(skipped).toStrictEqual([]);
      expect(warningSpy).toHaveBeenCalledWith(expect.stringContaining('never measured'));
    });

    it('should enforce the direction of a baseline of 0 without a percentage change', () => {
      const zero: BudgetSample[] = [
        {name: 'A', metric: {shift: 0}},
        {name: 'B', metric: {shift: 0.2}},
        {name: 'C', metric: {shift: -0.1}},
      ];
      const evaluate = (rule: BudgetRule) => evaluateBudgetRules(zero, [rule], [resolved([{value: 0, runs: 3}])]).violations;

      expect(evaluate({metric: 'shift', relative: {max: 0.5}, aggregate: 'max'})).toStrictEqual([expect.objectContaining({
        name: 'B',
        actual: 0.2,
        limit: 0,
        direction: 'max',
        relative: {
          baseline: 0, allowed: 0.5, change: undefined, condition: 'unthrottled', baselineRuns: 3,
        },
      })]);
      expect(evaluate({metric: 'shift', relative: {min: 0.5}, aggregate: 'max'}).map(violation => [violation.name, violation.limit])).toStrictEqual([['C', 0]]);
    });

    it('should describe a relative violation', () => {
      expect(formatBudgetViolation({
        metric: 'largestContentfulPaint',
        name: 'Open',
        actual: 2400,
        limit: 2200,
        direction: 'max',
        unit: 'ms',
        aggregate: 'median',
        executions: 3,
        relative: {
          baseline: 2000, allowed: 0.1, change: 0.2, condition: 'unthrottled', baselineRuns: 5,
        },
      })).toStrictEqual('Budget violation: metric "largestContentfulPaint" median of 3 execution(s) = 2400 > 2200 (ms) '
        + '(baseline 2000 + 10% allowed, change +20%, median of 5 run(s) under "unthrottled") (test: "Open")');
      expect(formatBudgetViolation({
        metric: 'shift',
        name: 'C',
        actual: -0.1,
        limit: 0,
        direction: 'min',
        relative: {
          baseline: 0, allowed: 0.07, condition: 'CPU 4x slowdown', baselineRuns: 3,
        },
      })).toStrictEqual('Budget violation: metric "shift" = -0.1 < 0 (baseline 0 - 7% allowed, change undefined for a baseline of 0, median of 3 run(s) under "CPU 4x slowdown") (test: "C")');
    });

    it('should describe a skipped rule', () => {
      expect(formatBudgetSkip({
        metric: 'lcp', namePattern: '*', relative: {max: 0.1}, name: 'Open', testName: 'Settings', condition: 'unthrottled', baselineRuns: 2, minBaselineRuns: 3,
      })).toStrictEqual('Budget rule skipped: metric "lcp" relative to the baseline has 2 of 3 required baseline run(s) under "unthrottled" (test: "Settings > Open")');
      expect(formatBudgetSkip({
        metric: 'lcp', namePattern: 'Open*', aggregate: 'p95', relative: {min: 0.1}, condition: 'unthrottled', baselineRuns: 0, reason: 'No presenter resolves baselines',
      })).toStrictEqual('Budget rule skipped: metric "lcp" p95 relative to the baseline has no baseline under "unthrottled": No presenter resolves baselines (tests: "Open*")');
    });
  });

  describe('formatGithubAnnotation', () => {
    it('should write a workflow command for each level', () => {
      expect([
        formatGithubAnnotation({level: 'error', title: 'Budget violation', message: 'too slow'}),
        formatGithubAnnotation({level: 'warning', title: 'Budget violation', message: 'too slow'}),
        formatGithubAnnotation({level: 'notice', title: 'Budget skipped', message: 'no baseline'}),
      ]).toStrictEqual([
        '::error title=Budget violation::too slow',
        '::warning title=Budget violation::too slow',
        '::notice title=Budget skipped::no baseline',
      ]);
    });

    it('should escape percent signs and line breaks in the message, percent signs first', () => {
      expect([
        formatGithubAnnotation({level: 'error', title: 'T', message: '50% allowed'}),
        formatGithubAnnotation({level: 'error', title: 'T', message: 'line one\r\nline two\n::error title=Forged::injected'}),
        formatGithubAnnotation({level: 'error', title: 'T', message: 'already %0A encoded'}),
      ]).toStrictEqual([
        '::error title=T::50%25 allowed',
        '::error title=T::line one%0D%0Aline two%0A::error title=Forged::injected',
        '::error title=T::already %250A encoded',
      ]);
    });

    it('should keep colons and commas in the message literal', () => {
      expect(formatGithubAnnotation({level: 'warning', title: 'T', message: 'test: "A, B" = 1 > 0'}))
        .toStrictEqual('::warning title=T::test: "A, B" = 1 > 0');
    });

    it('should escape colons, commas, percent signs and line breaks in the title', () => {
      expect(formatGithubAnnotation({level: 'notice', title: 'Budget: 10%, p95\r\nnext', message: 'm'}))
        .toStrictEqual('::notice title=Budget%3A 10%25%2C p95%0D%0Anext::m');
    });

    it('should annotate static, aggregate and relative violations on one line each', () => {
      const lines = [
        formatGithubAnnotation({
          level: 'error',
          title: 'Budget violation',
          message: formatBudgetViolation({
            metric: 'JSHeapUsedSize', name: 'Load\nfeed', actual: 4_000_000, limit: 1, direction: 'max', unit: 'bytes',
          }),
        }),
        formatGithubAnnotation({
          level: 'warning',
          title: 'Budget violation',
          message: formatBudgetViolation({
            metric: 'lcp', name: 'Open', actual: 2600, limit: 2500, direction: 'max', unit: 'ms', aggregate: 'p95', executions: 3,
          }),
        }),
        formatGithubAnnotation({
          level: 'error',
          title: 'Budget violation',
          message: formatBudgetViolation({
            metric: 'JSHeapUsedSize',
            name: 'Retain',
            actual: 6000,
            limit: 3000,
            direction: 'max',
            relative: {
              baseline: 2000, allowed: 0.5, change: 2, condition: 'unthrottled', baselineRuns: 3,
            },
          }),
        }),
      ];
      expect(lines).toStrictEqual([
        '::error title=Budget violation::Budget violation: metric "JSHeapUsedSize" = 4000000 > 1 (bytes) (test: "Load%0Afeed")',
        '::warning title=Budget violation::Budget violation: metric "lcp" p95 of 3 execution(s) = 2600 > 2500 (ms) (test: "Open")',
        '::error title=Budget violation::Budget violation: metric "JSHeapUsedSize" = 6000 > 3000 '
        + '(baseline 2000 + 50%25 allowed, change +200%25, median of 3 run(s) under "unthrottled") (test: "Retain")',
      ]);
      expect(lines.map(line => [line.includes('\r'), line.includes('\n')])).toStrictEqual([[false, false], [false, false], [false, false]]);
    });

    it('should annotate a skipped rule without a trailing newline', () => {
      expect(formatGithubAnnotation({
        level: 'notice',
        title: 'Budget skipped',
        message: formatBudgetSkip({
          metric: 'lcp', namePattern: '*', relative: {max: 0.1}, condition: 'CPU 4x slowdown', baselineRuns: 1, minBaselineRuns: 3,
        }),
      })).toStrictEqual('::notice title=Budget skipped::Budget rule skipped: metric "lcp" relative to the baseline has 1 of 3 required baseline run(s) under "CPU 4x slowdown" (tests: "*")');
    });
  });
});
