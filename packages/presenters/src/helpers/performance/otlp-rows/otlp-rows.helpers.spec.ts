/* eslint-disable @typescript-eslint/naming-convention -- the test data uses metric names of the observers */
import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  type ResultAccumulator,
  type TargetMetric,
  type TestPerformance,
} from '@test-metrics/core';
import {
  type OtlpRow,
} from '../../../otlp/otlp.interfaces';
import {
  addChunk,
} from './otlp-rows.helpers';

const performance = (start: number, end: number, stopMetrics: TargetMetric[], extra: Partial<TestPerformance> = {}): TestPerformance => ({
  name: 'loads the page',
  startMetrics: [],
  stopMetrics,
  samplingMetrics: [],
  startMeasurement: start,
  endMeasurement: end,
  ...extra,
});

const collect = (chunks: ResultAccumulator[]): Map<string, OtlpRow> => {
  const rows = new Map<string, OtlpRow>();
  for (const chunk of chunks) {
    addChunk(rows, chunk);
  }

  return rows;
};

describe('addChunk', () => {
  it('keeps the later stop value and the metrics of earlier chunks', () => {
    const rows = collect([
      {'case-1': {TEST_CASE_PARENT: performance(1000, 1100, [{type: 'page', metric: {JSHeapUsedSize: 1, totalBlockingTime: 5}}])}},
      {'case-1': {TEST_CASE_PARENT: performance(1000, 1200, [{type: 'page', metric: {JSHeapUsedSize: 2}}])}},
    ]);

    expect([...rows.values()]).toStrictEqual([{
      caseId: 'case-1',
      stepId: 'TEST_CASE_PARENT',
      name: 'loads the page',
      isTest: true,
      start: 1000,
      end: 1200,
      values: {JSHeapUsedSize: 2, totalBlockingTime: 5},
      pageMetrics: new Set(['JSHeapUsedSize', 'totalBlockingTime']),
      metadata: undefined,
      repeatEachIndex: undefined,
    }]);
  });

  it.each([
    ['page last', [{type: 'worker', metric: {JSHeapUsedSize: 1}}, {type: 'page', metric: {JSHeapUsedSize: 2}}]],
    ['page first', [{type: 'page', metric: {JSHeapUsedSize: 2}}, {type: 'worker', metric: {JSHeapUsedSize: 1}}]],
  ])('prefers the page over other targets with the %s', (_order, stopMetrics) => {
    const rows = collect([{'case-1': {TEST_CASE_PARENT: performance(1000, 1100, stopMetrics)}}]);

    expect(rows.get('case-1|TEST_CASE_PARENT')?.values).toStrictEqual({JSHeapUsedSize: 2});
  });

  it('prefers the page over a worker of a later chunk', () => {
    const rows = collect([
      {'case-1': {TEST_CASE_PARENT: performance(1000, 1100, [{type: 'page', metric: {JSHeapUsedSize: 2}}])}},
      {'case-1': {TEST_CASE_PARENT: performance(1000, 1200, [{type: 'worker', metric: {JSHeapUsedSize: 1}}])}},
    ]);

    expect(rows.get('case-1|TEST_CASE_PARENT')?.values).toStrictEqual({JSHeapUsedSize: 2});
  });

  it('keeps the later value of other targets without a page', () => {
    const rows = collect([
      {'case-1': {TEST_CASE_PARENT: performance(1000, 1100, [{type: 'worker', metric: {JSHeapUsedSize: 1}}])}},
      {'case-1': {TEST_CASE_PARENT: performance(1000, 1200, [{type: 'worker', metric: {JSHeapUsedSize: 2}}, {type: 'iframe', metric: {JSHeapUsedSize: 3}}])}},
    ]);

    expect(rows.get('case-1|TEST_CASE_PARENT')?.values).toStrictEqual({JSHeapUsedSize: 3});
  });

  it('drops values that are not finite numbers', () => {
    const rows = collect([{
      'case-1': {
        TEST_CASE_PARENT: performance(1000, 1100, [{
          type: 'page',
          metric: {
            JSHeapUsedSize: 2, url: 'https://example.com', TaskDuration: Number.NaN, totalBlockingTime: Number.POSITIVE_INFINITY, Nodes: Number.NEGATIVE_INFINITY,
          },
        }]),
      },
    }]);

    expect(rows.get('case-1|TEST_CASE_PARENT')?.values).toStrictEqual({JSHeapUsedSize: 2});
  });

  it('ignores start and sampling metrics', () => {
    const rows = collect([{
      'case-1': {
        TEST_CASE_PARENT: performance(1000, 1100, [], {
          startMetrics: [{type: 'page', metric: {JSHeapUsedSize: 1}}],
          samplingMetrics: [{type: 'page', metric: {JSHeapUsedSize: 2}}],
        }),
      },
    }]);

    expect(rows.get('case-1|TEST_CASE_PARENT')?.values).toStrictEqual({});
  });

  it('marks only the test as test and keeps its first metadata and repeat index', () => {
    const rows = collect([
      {'case-1': {TEST_CASE_PARENT: performance(1000, 1000, [], {metadata: {commit: 'abc'}, execution: {repeatEachIndex: 1, retry: 0}})}},
      {'case-1': {'step-1': performance(1010, 1050, [], {name: 'open menu'})}},
      {'case-1': {TEST_CASE_PARENT: performance(1000, 1100, [], {metadata: {commit: 'def'}, execution: {repeatEachIndex: 2, retry: 1}})}},
    ]);

    expect([...rows.values()]).toStrictEqual([
      {
        caseId: 'case-1', stepId: 'TEST_CASE_PARENT', name: 'loads the page', isTest: true, start: 1000, end: 1100, values: {}, pageMetrics: new Set(), metadata: {commit: 'abc'}, repeatEachIndex: 1,
      },
      {
        caseId: 'case-1', stepId: 'step-1', name: 'open menu', isTest: false, start: 1010, end: 1050, values: {}, pageMetrics: new Set(), metadata: undefined, repeatEachIndex: undefined,
      },
    ]);
  });

  it('keeps the earliest start and the latest end in any order', () => {
    const rows = collect([
      {'case-1': {TEST_CASE_PARENT: performance(1000, 1200, [])}},
      {'case-1': {TEST_CASE_PARENT: performance(900, 1100, [])}},
    ]);

    expect(rows.get('case-1|TEST_CASE_PARENT')).toMatchObject({start: 900, end: 1200});
  });

  it('keeps two cases with the same name as two rows', () => {
    const rows = collect([{
      'case-1': {TEST_CASE_PARENT: performance(1000, 1100, [{type: 'page', metric: {JSHeapUsedSize: 1}}], {execution: {repeatEachIndex: 0, retry: 0}})},
      'case-2': {TEST_CASE_PARENT: performance(2000, 2100, [{type: 'page', metric: {JSHeapUsedSize: 2}}], {execution: {repeatEachIndex: 1, retry: 0}})},
    }]);

    expect([...rows.keys()]).toStrictEqual(['case-1|TEST_CASE_PARENT', 'case-2|TEST_CASE_PARENT']);
    expect(rows.get('case-1|TEST_CASE_PARENT')).toMatchObject({name: 'loads the page', repeatEachIndex: 0, values: {JSHeapUsedSize: 1}});
    expect(rows.get('case-2|TEST_CASE_PARENT')).toMatchObject({name: 'loads the page', repeatEachIndex: 1, values: {JSHeapUsedSize: 2}});
  });
});
