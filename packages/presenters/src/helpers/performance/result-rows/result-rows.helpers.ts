import {
  type ResultAccumulator,
  testCaseParent,
} from '@test-metrics/core';
import {
  type ResultRow,
  type ResultRowCallbacks,
} from './result-rows.interfaces';

/**
 * Merge a chunk of results into one row per test and step, keyed by case and step id
 *
 * @param rows rows collected so far, updated in place
 * @param chunk results written to the presenter
 * @param callbacks extend the first measurement of a test or step to a row, and take the metric values of the stop measurements of a chunk into its row
 */
export const mergeChunk = <Row extends ResultRow>(
  rows: Map<string, Row>,
  chunk: ResultAccumulator,
  {createRow, collectValues}: ResultRowCallbacks<Row>,
): void => {
  for (const [caseId, steps] of Object.entries(chunk)) {
    for (const [stepId, performance] of Object.entries(steps)) {
      const key = `${caseId}|${stepId}`;
      const row = rows.get(key) ?? createRow({
        caseId, stepId, name: performance.name, isTest: stepId === testCaseParent, start: performance.startMeasurement, end: performance.endMeasurement, values: {},
      });
      row.start = Math.min(row.start, performance.startMeasurement);
      row.end = Math.max(row.end, performance.endMeasurement);
      row.metadata ??= performance.metadata;
      row.repeatEachIndex ??= performance.execution?.repeatEachIndex;

      collectValues(row, performance.stopMetrics);
      rows.set(key, row);
    }
  }
};
