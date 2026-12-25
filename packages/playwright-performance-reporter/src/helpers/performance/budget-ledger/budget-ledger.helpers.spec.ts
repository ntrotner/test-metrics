import {
  type PresenterWriter,
  type ResultAccumulator,
  testCaseParent,
} from '@test-metrics/core';
import {
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import {
  BudgetLedger,
} from '.';

const stoppedTest = (value: number): ResultAccumulator => ({
  'test-1': {
    [testCaseParent]: {
      name: 'title > path',
      startMetrics: [],
      stopMetrics: [{metric: {value, ignored: 1}}],
      samplingMetrics: [],
      startMeasurement: 0,
      endMeasurement: 0,
      conditions: {cpuSlowdown: 4, disableCache: false, description: 'CPU 4x slowdown'},
    },
  },
});

const presenterWith = (resolveBudgetRules?: PresenterWriter['resolveBudgetRules']): PresenterWriter => ({
  write: vi.fn<PresenterWriter['write']>(async () => true),
  close: vi.fn<PresenterWriter['close']>(async () => true),
  delete: vi.fn<PresenterWriter['delete']>(async () => true),
  ...(resolveBudgetRules ? {resolveBudgetRules} : {}),
});

describe('BudgetLedger', () => {
  it('should reject an invalid rule when it is created', () => {
    expect(() => new BudgetLedger({rules: [{metric: 'value'}]})).toThrow('Invalid budget rule for "value"');
  });

  it('should evaluate nothing without budgets', async () => {
    const ledger = new BudgetLedger(undefined);
    ledger.record([stoppedTest(10)]);

    await expect(ledger.evaluate([], false)).resolves.toBeUndefined();
  });

  it('should keep the budget metrics under the name of the test and fail the run on a violation', async () => {
    const ledger = new BudgetLedger({rules: [{metric: 'value', max: 5}]});
    ledger.nameTest('test-1', 'title > path');
    ledger.record([stoppedTest(10)]);

    const verdict = await ledger.evaluate([], false);

    expect({samples: ledger['samples'], failsRun: verdict?.failsRun, violations: verdict?.evaluation.violations.length}).toStrictEqual({
      samples: [{name: 'title > path', testName: 'title > path', metric: {value: 10}}],
      failsRun: true,
      violations: 1,
    });
  });

  it('should keep the metrics of all chunks of one attempt in their order', () => {
    const ledger = new BudgetLedger({rules: [{metric: 'value', max: 5}]});

    ledger.record([stoppedTest(1), stoppedTest(2)]);

    expect(ledger['samples'].map(sample => sample.metric)).toStrictEqual([{value: 1}, {value: 2}]);
  });

  it('should not fail the run when violations only warn', async () => {
    const ledger = new BudgetLedger({rules: [{metric: 'value', max: 5}], onViolation: 'warn'});
    ledger.record([stoppedTest(10)]);

    const verdict = await ledger.evaluate([], false);

    expect(verdict?.failsRun).toBe(false);
  });

  it('should keep the attempts of a retried test as executions of their own', () => {
    const ledger = new BudgetLedger({rules: [{metric: 'value', max: 5}]});
    ledger.nameTest('test-1', 'title > path');

    ledger.record([stoppedTest(1)]);
    ledger.record([stoppedTest(2)]);

    expect(ledger['executions']).toStrictEqual([
      {name: 'title > path', testName: 'title > path', metrics: [{value: 1}]},
      {name: 'title > path', testName: 'title > path', metrics: [{value: 2}]},
    ]);
  });

  it('should report the rules that checked nothing without failing the run', async () => {
    const ledger = new BudgetLedger({rules: [{metric: 'value', max: 50}, {metric: 'missing', max: 5}, {metric: 'value', max: 5, namePattern: 'renamed'}]});
    ledger.record([stoppedTest(10)]);

    await expect(ledger.evaluate([], false)).resolves.toStrictEqual({
      failsRun: false,
      evaluation: {
        violations: [],
        skipped: [],
        unchecked: [
          {
            metric: 'missing', namePattern: '*', aggregate: undefined, kind: 'unchecked', reason: 'never-measured',
          },
          {
            metric: 'value', namePattern: 'renamed', aggregate: undefined, kind: 'unchecked', reason: 'no-match',
          },
        ],
      },
    });
  });

  it('should report a retry without a value as an unchecked execution of the test without failing the run', async () => {
    const ledger = new BudgetLedger({rules: [{metric: 'value', max: 50}]});
    ledger.nameTest('test-1', 'title > path');
    ledger.record([stoppedTest(10)]);
    ledger.record([stoppedTest(Number.NaN)]);

    await expect(ledger.evaluate([], false)).resolves.toMatchObject({
      failsRun: false,
      evaluation: {
        unchecked: [{
          kind: 'partly-unchecked', executions: 2, uncheckedExecutions: 1, identities: [{name: 'title > path', testName: 'title > path'}],
        }],
      },
    });
  });

  it('should only skip a relative rule that has values but no baseline', async () => {
    const ledger = new BudgetLedger({rules: [{metric: 'value', relative: {max: 0.1}}]});
    ledger.record([stoppedTest(10)]);

    const verdict = await ledger.evaluate([], false);

    expect({skipped: verdict?.evaluation.skipped.length, unchecked: verdict?.evaluation.unchecked}).toStrictEqual({skipped: 1, unchecked: []});
  });

  it('should resolve relative rules for the conditions of the first chunk that has them', async () => {
    const resolveBudgetRules = vi.fn<NonNullable<PresenterWriter['resolveBudgetRules']>>(async () => []);
    const ledger = new BudgetLedger({rules: [{metric: 'value', relative: {max: 0.1}}]});
    ledger.noteRunCondition({'test-0': {}});
    ledger.noteRunCondition(stoppedTest(10));

    await ledger.evaluate([presenterWith(), presenterWith(resolveBudgetRules)], false);

    expect(resolveBudgetRules.mock.calls[0]?.[0].condition).toBe('CPU 4x slowdown');
  });
});
