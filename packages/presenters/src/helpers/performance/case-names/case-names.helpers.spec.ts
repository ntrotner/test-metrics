import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  type OrderedSummaryRow,
} from '../summary-rows';
import {
  freeTestName,
  nameCases,
} from './case-names.helpers';

type RowOptions = {
  caseId?: string;
  isTest?: boolean;
  repeat?: number;
  occurrence?: number;
};

const orderedRow = (name: string, options: RowOptions = {}): OrderedSummaryRow => {
  const caseId = options.caseId ?? 'case';
  const isTest = options.isTest ?? true;
  return {
    row: {
      caseId, stepId: isTest ? 'TEST_CASE_PARENT' : name, name, isTest, start: 1000, end: 2500, values: {},
    },
    key: caseId,
    repeat: options.repeat,
    occurrence: options.occurrence ?? 0,
  };
};

const namesOf = (rows: OrderedSummaryRow[]): Array<[string, string]> => nameCases(rows).map(({classname, name}) => [classname, name]);

describe('nameCases', () => {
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

  it('gives one more test-level case the first number its title is free at', () => {
    const named = nameCases([orderedRow(' > Budget', {caseId: 'first'}), orderedRow(' > Budget', {caseId: 'second'}), orderedRow('Budget', {caseId: 'first', isTest: false})]);

    expect([freeTestName(named, 'Budget'), freeTestName(named, 'Load')]).toStrictEqual(['Budget (3)', 'Load']);
  });
});
