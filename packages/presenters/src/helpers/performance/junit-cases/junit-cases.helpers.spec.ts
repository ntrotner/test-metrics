/* eslint-disable @typescript-eslint/naming-convention -- the test data uses the CDP metric names */
import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  type BudgetViolation,
} from '@test-metrics/core';
import {
  type OrderedSummaryRow,
} from '../summary-rows';
import {
  buildJunitCases,
} from './junit-cases.helpers';

type RowOptions = {
  caseId?: string;
  isTest?: boolean;
  values?: Record<string, number>;
  repeat?: number;
  occurrence?: number;
};

const orderedRow = (name: string, options: RowOptions = {}): OrderedSummaryRow => {
  const caseId = options.caseId ?? 'case';
  const isTest = options.isTest ?? true;
  return {
    row: {
      caseId, stepId: isTest ? 'TEST_CASE_PARENT' : name, name, isTest, start: 1000, end: 2500, values: options.values ?? {},
    },
    key: caseId,
    repeat: options.repeat,
    occurrence: options.occurrence ?? 0,
  };
};

const violation = (name: string): BudgetViolation => ({
  metric: 'JSHeapUsedSize', name, actual: 10, limit: 1, direction: 'max',
});

const namesOf = (rows: OrderedSummaryRow[]): Array<[string, string]> => buildJunitCases({
  rows, violations: [], metrics: [], violationsAs: 'failure',
}).map(testcase => [testcase.classname, testcase.name]);

describe('buildJunitCases', () => {
  it('turns a test and its step into testcases with their duration and metrics', () => {
    const cases = buildJunitCases({
      rows: [
        orderedRow(' > chromium > Profile', {values: {JSHeapUsedSize: 2_097_152, totalBlockingTime: 12.5}}),
        orderedRow('Open', {isTest: false}),
      ],
      violations: [],
      metrics: ['largestContentfulPaint', 'JSHeapUsedSize', 'totalBlockingTime'],
      violationsAs: 'failure',
    });

    expect(cases).toStrictEqual([
      {
        classname: 'chromium > Profile',
        name: 'chromium > Profile',
        time: 1.5,
        isTest: true,
        properties: [
          {name: 'duration', value: '1500'},
          {name: 'JSHeapUsedSize', value: '2097152'},
          {name: 'totalBlockingTime', value: '12.5'},
        ],
        failures: [],
        systemOut: ['duration: 1.50 s', 'JSHeapUsedSize: 2.0 MB', 'totalBlockingTime: 13 ms'],
      },
      {
        classname: 'chromium > Profile',
        name: 'Open',
        time: 1.5,
        isTest: false,
        properties: [{name: 'duration', value: '1500'}],
        failures: [],
        systemOut: ['duration: 1.50 s'],
      },
    ]);
  });

  it('names repeats by their repeat and keeps their steps in the class of the repeat', () => {
    expect(namesOf([
      orderedRow(' > Load', {caseId: 'first', repeat: 0}),
      orderedRow('Open', {caseId: 'first', isTest: false}),
      orderedRow(' > Load', {caseId: 'second', repeat: 1}),
      orderedRow('Open', {caseId: 'second', isTest: false}),
    ])).toStrictEqual([
      ['Load (repeat 1)', 'Load (repeat 1)'],
      ['Load (repeat 1)', 'Open'],
      ['Load (repeat 2)', 'Load (repeat 2)'],
      ['Load (repeat 2)', 'Open'],
    ]);
  });

  it('numbers steps of a test with the same name from the second on', () => {
    expect(namesOf([
      orderedRow(' > Load'),
      orderedRow('Open', {isTest: false}),
      orderedRow('Open', {isTest: false, occurrence: 1}),
      orderedRow('Open', {isTest: false, occurrence: 2}),
    ])).toStrictEqual([
      ['Load', 'Load'],
      ['Load', 'Open'],
      ['Load', 'Open (2)'],
      ['Load', 'Open (3)'],
    ]);
  });

  it('numbers tests with the same title and skips a number that a literal title already took', () => {
    expect(namesOf([
      orderedRow(' > A', {caseId: 'first'}),
      orderedRow(' > A (2)', {caseId: 'second'}),
      orderedRow(' > A', {caseId: 'third'}),
      orderedRow(' > A (2)', {caseId: 'fourth'}),
    ])).toStrictEqual([
      ['A', 'A'],
      ['A (2)', 'A (2)'],
      ['A (3)', 'A (3)'],
      ['A (2) (2)', 'A (2) (2)'],
    ]);
  });

  it('puts steps without a test into the class of an unknown test and never names a case by its case id', () => {
    expect(namesOf([
      orderedRow(' > Load', {caseId: 'case-1'}),
      orderedRow('Open', {caseId: 'case-2', isTest: false}),
      orderedRow('Open', {caseId: 'case-3', isTest: false}),
    ])).toStrictEqual([
      ['Load', 'Load'],
      ['(unknown test)', 'Open'],
      ['(unknown test)', 'Open (2)'],
    ]);
  });

  // The budget ledger names a violation after `TestPerformance.name`: the title path of a test joined with ` > `
  // (starting with ` > ` for the root suite), or the title path of a step within its test
  it('fails every test and step whose title the violation names, as the budget ledger names them', () => {
    const failuresOf = (violations: BudgetViolation[]) => buildJunitCases({
      rows: [
        orderedRow(' > chromium > Profile', {caseId: 'first', repeat: 0}),
        orderedRow('Outer > Inner', {caseId: 'first', isTest: false}),
        orderedRow(' > chromium > Profile', {caseId: 'second', repeat: 1}),
        orderedRow('Inner', {caseId: 'second', isTest: false}),
      ],
      violations,
      metrics: [],
      violationsAs: 'failure',
    }).map(testcase => [testcase.name, testcase.failures]);

    const message = 'Budget violation: metric "JSHeapUsedSize" = 10 > 1 (test: " > chromium > Profile")';
    expect(failuresOf([violation(' > chromium > Profile'), violation('Outer > Inner')])).toStrictEqual([
      ['chromium > Profile (repeat 1)', [{message, type: 'BudgetViolation'}]],
      ['Outer > Inner', [{message: 'Budget violation: metric "JSHeapUsedSize" = 10 > 1 (test: "Outer > Inner")', type: 'BudgetViolation'}]],
      ['chromium > Profile (repeat 2)', [{message, type: 'BudgetViolation'}]],
      ['Inner', []],
    ]);
  });

  it('collects violations that match no test or step in a Budget testcase named apart from a test called Budget', () => {
    const cases = buildJunitCases({
      rows: [orderedRow(' > Budget')],
      violations: [violation(' > Gone'), violation('Removed step')],
      metrics: [],
      violationsAs: 'failure',
    });

    expect(cases.map(({classname, name, isTest, time, failures}) => ({
      classname, name, isTest, time, failures: failures.map(failure => failure.message),
    }))).toStrictEqual([
      {
        classname: 'Budget', name: 'Budget', isTest: true, time: 1.5, failures: [],
      },
      {
        classname: 'Budget (2)',
        name: 'Budget (2)',
        isTest: false,
        time: 0,
        failures: [
          'Budget violation: metric "JSHeapUsedSize" = 10 > 1 (test: " > Gone")',
          'Budget violation: metric "JSHeapUsedSize" = 10 > 1 (test: "Removed step")',
        ],
      },
    ]);
  });

  it('writes violations as lines of system-out without failures when asked to', () => {
    const cases = buildJunitCases({
      rows: [orderedRow(' > Profile', {values: {JSHeapUsedSize: 1024}})],
      violations: [violation(' > Profile'), violation('Gone')],
      metrics: ['JSHeapUsedSize'],
      violationsAs: 'system-out',
    });

    expect(cases.map(({name, failures, systemOut}) => ({name, failures, systemOut}))).toStrictEqual([
      {
        name: 'Profile',
        failures: [],
        systemOut: ['duration: 1.50 s', 'JSHeapUsedSize: 1.0 kB', 'Budget violation: metric "JSHeapUsedSize" = 10 > 1 (test: " > Profile")'],
      },
      {name: 'Budget', failures: [], systemOut: ['Budget violation: metric "JSHeapUsedSize" = 10 > 1 (test: "Gone")']},
    ]);
  });
});
