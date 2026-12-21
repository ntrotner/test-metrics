import {
  entityDurationMetric,
  metricUnit,
} from '@test-metrics/core';
import {
  csvNumber,
  csvRow,
} from '../helpers/performance/csv-cell';
import {
  nameCases,
} from '../helpers/performance/case-names';
import {
  csvDurationName,
  csvHeader,
} from './csv.consts';
import {
  type CsvReport,
} from './csv.interfaces';

/**
 * CSV of a run: a header, then one row per test or step and metric, its duration first.
 * Tests and steps are named as in the JUnit report, so both files name the same test alike; a test row leaves the step cell empty.
 *
 * @param report tests, steps and the metrics to write
 */
export function renderCsv(report: CsvReport): string {
  const lines = nameCases(report.rows).flatMap(({row, classname: test, name}) => {
    const step = row.isTest ? '' : name;
    const duration = csvRow([test, step, csvDurationName, csvNumber(row.end - row.start), metricUnit(entityDurationMetric)]);
    return [duration, ...report.metrics.flatMap(metric => {
      const value = row.values[metric];
      return value === undefined ? [] : [csvRow([test, step, metric, csvNumber(value), metricUnit(metric)])];
    })];
  });
  return csvRow(csvHeader) + lines.join('');
}
