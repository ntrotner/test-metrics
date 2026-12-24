/* eslint-disable @typescript-eslint/naming-convention -- the test data uses the CDP metric names */
import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  type ResultAccumulator,
} from '@test-metrics/core';
import {
  repeatLabel,
  SummaryRows,
  testTitle,
} from './summary-rows.helpers';

const entry = (name: string, start: number, end: number, extra: Record<string, unknown> = {}) => ({
  name,
  startMetrics: [],
  stopMetrics: [],
  samplingMetrics: [],
  startMeasurement: start,
  endMeasurement: end,
  ...extra,
});

const rowsOf = (chunks: ResultAccumulator[]): SummaryRows => {
  const rows = new SummaryRows();
  for (const chunk of chunks) {
    rows.add(chunk);
  }

  return rows;
};

describe('SummaryRows', () => {
  it('merges the chunks of a step into one row', () => {
    const rows = rowsOf([
      {case: {TEST_CASE_PARENT: entry(' > Profile', 1000, 1000, {metadata: {commit: 'abc'}})}},
      {case: {step: entry('Open', 1100, 1100, {stopMetrics: [{type: 'page', metric: {JSHeapUsedSize: 5}}]})}},
      {case: {step: entry('Open', 1050, 2000, {stopMetrics: [{type: 'page', metric: {JSHeapUsedSize: 7, label: 'text'}}], metadata: {commit: 'def'}})}},
    ]);

    expect(rows.ordered().map(({row}) => row)).toStrictEqual([
      {
        caseId: 'case', stepId: 'TEST_CASE_PARENT', name: ' > Profile', isTest: true, start: 1000, end: 1000, values: {}, metadata: {commit: 'abc'}, repeatEachIndex: undefined,
      },
      {
        caseId: 'case', stepId: 'step', name: 'Open', isTest: false, start: 1050, end: 2000, values: {JSHeapUsedSize: 7}, metadata: {commit: 'def'}, repeatEachIndex: undefined,
      },
    ]);
  });

  it('prefers the values of pages over other targets', () => {
    const rows = rowsOf([
      {case: {TEST_CASE_PARENT: entry(' > Profile', 1000, 1000, {stopMetrics: [{type: 'page', metric: {JSHeapUsedSize: 8}}, {type: 'worker', metric: {JSHeapUsedSize: 1, totalBlockingTime: 3}}]})}},
      {case: {TEST_CASE_PARENT: entry(' > Profile', 1000, 1000, {stopMetrics: [{type: 'worker', metric: {JSHeapUsedSize: 2}}]})}},
    ]);

    expect(rows.ordered()[0]?.row.values).toStrictEqual({JSHeapUsedSize: 8, totalBlockingTime: 3});
  });

  it('groups the steps below their test, tests by start, steps without a test last', () => {
    const rows = rowsOf([
      {orphan: {lonely: entry('Lonely', 10, 20)}},
      {second: {TEST_CASE_PARENT: entry(' > Second', 3000, 4000), stepB: entry('Load', 3100, 3200)}},
      {first: {TEST_CASE_PARENT: entry(' > First', 1000, 2000), stepB: entry('Load', 1500, 1600), stepA: entry('Load', 1100, 1200)}},
    ]);

    expect(rows.ordered().map(({row, key, repeat, occurrence}) => ({
      name: row.name, key, repeat, occurrence,
    }))).toStrictEqual([
      {
        name: ' > First', key: 'first', repeat: undefined, occurrence: 0,
      },
      {
        name: 'Load', key: 'first|Load|0', repeat: undefined, occurrence: 0,
      },
      {
        name: 'Load', key: 'first|Load|1', repeat: undefined, occurrence: 1,
      },
      {
        name: ' > Second', key: 'second', repeat: undefined, occurrence: 0,
      },
      {
        name: 'Load', key: 'second|Load|0', repeat: undefined, occurrence: 0,
      },
      {
        name: 'Lonely', key: 'orphan|Lonely|0', repeat: undefined, occurrence: 0,
      },
    ]);
  });

  it('keys the repeats of a test by its first repeat', () => {
    const rows = rowsOf([
      {second: {TEST_CASE_PARENT: entry(' > Profile', 1000, 2000, {execution: {repeatEachIndex: 1}}), step: entry('Open', 1100, 1200)}},
      {first: {TEST_CASE_PARENT: entry(' > Profile', 3000, 4000, {execution: {repeatEachIndex: 0}})}},
      {single: {TEST_CASE_PARENT: entry(' > Single', 5000, 6000, {execution: {repeatEachIndex: 0}})}},
    ]);

    expect(rows.ordered().map(({key, repeat}) => ({key, repeat}))).toStrictEqual([
      {key: 'first', repeat: 1},
      {key: 'first|Open|0', repeat: 1},
      {key: 'first', repeat: 0},
      {key: 'single', repeat: undefined},
    ]);
  });

  it('orders no rows before the first chunk', () => {
    expect(new SummaryRows().ordered()).toStrictEqual([]);
  });

  it('labels a test by its title, without the path prefix, and its repeat', () => {
    const [test] = rowsOf([{case: {TEST_CASE_PARENT: entry(' > chromium > Profile', 1000, 2000)}}]).ordered();

    expect({
      title: testTitle(test!.row),
      once: repeatLabel('Profile', undefined),
      repeated: repeatLabel('Profile', 0),
    }).toStrictEqual({title: 'chromium > Profile', once: 'Profile', repeated: 'Profile (repeat 1)'});
  });
});
