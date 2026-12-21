/* eslint-disable @typescript-eslint/naming-convention -- the test data uses the CDP metric names */
import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  type OrderedSummaryRow,
  type SummaryRow,
} from '../helpers/performance/summary-rows';
import {
  renderCsv,
} from './csv.template';

const ordered = (row: Partial<SummaryRow>, extra: Partial<OrderedSummaryRow> = {}): OrderedSummaryRow => ({
  row: {
    caseId: 'case-1',
    stepId: 'TEST_CASE_PARENT',
    name: ' > Profile',
    isTest: true,
    start: 1000,
    end: 2500,
    values: {},
    ...row,
  },
  key: 'case-1',
  occurrence: 0,
  ...extra,
});

describe('renderCsv', () => {
  it('writes only the header without rows', () => {
    expect(renderCsv({rows: [], metrics: ['JSHeapUsedSize']})).toBe('test,step,metric,value,unit\r\n');
  });

  it('writes the duration and the selected metrics a test and its steps have, with an empty step cell for the test', () => {
    const csv = renderCsv({
      rows: [
        ordered({values: {JSHeapUsedSize: 2048, largestContentfulPaint: 640.5}}),
        ordered({
          stepId: 'id-open', name: 'Open', isTest: false, start: 1000, end: 1250, values: {JSHeapUsedSize: 1e21},
        }),
      ],
      metrics: ['largestContentfulPaint', 'JSHeapUsedSize', 'totalBlockingTime'],
    });

    expect(csv).toBe([
      'test,step,metric,value,unit',
      'Profile,,duration,1500,ms',
      'Profile,,largestContentfulPaint,640.5,ms',
      'Profile,,JSHeapUsedSize,2048,bytes',
      'Profile,Open,duration,250,ms',
      'Profile,Open,JSHeapUsedSize,1e+21,bytes',
      '',
    ].join('\r\n'));
  });

  it('quotes titles with commas, quotes and line breaks', () => {
    const csv = renderCsv({
      rows: [
        ordered({name: ' > checkout, "guest"'}),
        ordered({
          stepId: 'id-pay', name: 'pay\nnow', isTest: false, end: 1000,
        }),
      ],
      metrics: [],
    });

    expect(csv).toBe([
      'test,step,metric,value,unit',
      '"checkout, ""guest""",,duration,1500,ms',
      '"checkout, ""guest""","pay\nnow",duration,0,ms',
      '',
    ].join('\r\n'));
  });

  it('names repeats, duplicate steps and orphan steps like the JUnit report', () => {
    const csv = renderCsv({
      rows: [
        ordered({}, {repeat: 0}),
        ordered({
          stepId: 'id-a', name: 'Open', isTest: false, end: 1000,
        }),
        ordered({
          stepId: 'id-b', name: 'Open', isTest: false, end: 1000,
        }, {occurrence: 1}),
        ordered({caseId: 'case-2'}, {key: 'case-1', repeat: 1}),
        ordered({
          caseId: 'case-3', stepId: 'id-c', name: 'Lost', isTest: false, end: 1000,
        }),
      ],
      metrics: [],
    });

    expect(csv.split('\r\n')).toStrictEqual([
      'test,step,metric,value,unit',
      'Profile (repeat 1),,duration,1500,ms',
      'Profile (repeat 1),Open,duration,0,ms',
      'Profile (repeat 1),Open (2),duration,0,ms',
      'Profile (repeat 2),,duration,1500,ms',
      '(unknown test),Lost,duration,0,ms',
      '',
    ]);
  });
});
