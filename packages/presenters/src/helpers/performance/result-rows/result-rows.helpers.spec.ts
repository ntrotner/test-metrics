import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  type TargetMetric,
  type TestPerformance,
  testCaseParent,
} from '@test-metrics/core';
import {
  type ResultRow,
} from './result-rows.interfaces';
import {
  mergeChunk,
} from './result-rows.helpers';

const performance = (start: number, end: number, extra: Partial<TestPerformance> = {}): TestPerformance => ({
  name: 'loads the page',
  startMetrics: [],
  stopMetrics: [],
  samplingMetrics: [],
  startMeasurement: start,
  endMeasurement: end,
  ...extra,
});

const identity = (row: ResultRow): ResultRow => row;
const ignoreValues = (): void => undefined;

describe('mergeChunk', () => {
  it('should merge chunks of a test into one row with the earliest start and the latest end', () => {
    const rows = new Map<string, ResultRow>();

    mergeChunk(rows, {case: {[testCaseParent]: performance(200, 300, {metadata: {commit: 'abc'}, execution: {retry: 0, repeatEachIndex: 1}})}}, {createRow: identity, collectValues: ignoreValues});
    mergeChunk(rows, {case: {[testCaseParent]: performance(100, 250, {metadata: {commit: 'def'}, execution: {retry: 0, repeatEachIndex: 2}})}}, {createRow: identity, collectValues: ignoreValues});

    expect([...rows.entries()]).toStrictEqual([[`case|${testCaseParent}`, {
      caseId: 'case', stepId: testCaseParent, name: 'loads the page', isTest: true, start: 100, end: 300, values: {}, metadata: {commit: 'abc'}, repeatEachIndex: 1,
    }]]);
  });

  it('should keep steps apart from their test', () => {
    const rows = new Map<string, ResultRow>();

    mergeChunk(rows, {case: {[testCaseParent]: performance(100, 300), step: performance(150, 200)}}, {createRow: identity, collectValues: ignoreValues});

    expect([...rows.values()].map(({stepId, isTest}) => ({stepId, isTest}))).toStrictEqual([
      {stepId: testCaseParent, isTest: true},
      {stepId: 'step', isTest: false},
    ]);
  });

  it('should create a row once and pass the stop metrics of every chunk to the collector', () => {
    const rows = new Map<string, ResultRow & {created: number}>();
    const collected: TargetMetric[][] = [];
    const stopMetrics: TargetMetric[] = [{type: 'page', metric: {heapSize: 1}}];

    for (let index = 0; index < 2; index++) {
      mergeChunk(rows, {case: {[testCaseParent]: performance(100, 200, {stopMetrics})}}, {
        createRow: row => ({...row, created: index}),
        collectValues(_row, metrics) {
          collected.push(metrics);
        },
      });
    }

    expect(rows.get(`case|${testCaseParent}`)?.created).toBe(0);
    expect(collected).toStrictEqual([stopMetrics, stopMetrics]);
  });
});
