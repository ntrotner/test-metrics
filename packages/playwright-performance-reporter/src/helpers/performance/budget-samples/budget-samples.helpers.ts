import {
  type BudgetExecution,
  type BudgetSample,
  type Metric,
  type ResultAccumulator,
  type TestPerformance,
  stepEntriesOf,
} from '@test-metrics/core';

/**
 * Only the metrics that budgets refer to
 *
 * @param metric metrics of one observer
 * @param budgetMetrics metrics of the budget rules
 */
function budgetMetricsOf(metric: Metric, budgetMetrics: string[]): Metric {
  return Object.fromEntries(Object.entries(metric).filter(([key]) => budgetMetrics.includes(key)));
}

/**
 * Whether the chunk holds the 'onStop' measurement. A sampled chunk also sets `endMeasurementOffset`, so the offset
 * only marks a stop without samples.
 *
 * @param performance measurement of a test or step in one chunk
 */
function isStopped(performance: TestPerformance): boolean {
  return performance.stopMetrics.length > 0
    || (performance.endMeasurementOffset !== undefined && performance.samplingMetrics.length === 0);
}

/**
 * The final metrics that budgets refer to, without large payloads like heap dumps
 *
 * @param results result accumulator after the 'onStop' measurement
 * @param budgetMetrics metrics of the budget rules
 * @param testNames name of each test by its id, which groups the repeats of a test for aggregated budgets
 */
export function budgetSamplesOf(results: ResultAccumulator, budgetMetrics: string[], testNames: Map<string, string>): BudgetSample[] {
  return stepEntriesOf(results).flatMap(({caseId, performance}) => performance.stopMetrics.map(targetMetric => ({
    name: performance.name,
    testName: testNames.get(caseId),
    metric: budgetMetricsOf(targetMetric.metric, budgetMetrics),
  })));
}

/**
 * The stopped runs of the tests and steps in one attempt, also those whose observers returned nothing
 *
 * @param chunks everything measured in the attempt. A retry repeats the ids, so its chunks belong to another call
 * @param budgetMetrics metrics of the budget rules
 * @param testNames name of each test by its id
 * @returns one execution per test and step, with the metrics of all its observers
 */
export function budgetExecutionsOf(chunks: ResultAccumulator[], budgetMetrics: string[], testNames: Map<string, string>): BudgetExecution[] {
  const executions = new Map<string, BudgetExecution>();
  for (const {caseId, stepId, performance} of chunks.flatMap(chunk => stepEntriesOf(chunk))) {
    if (!isStopped(performance)) {
      continue;
    }

    const key = JSON.stringify([caseId, stepId]);
    const execution = executions.get(key) ?? {name: performance.name, testName: testNames.get(caseId), metrics: []};
    execution.metrics.push(...performance.stopMetrics.map(({metric}) => budgetMetricsOf(metric, budgetMetrics)));
    executions.set(key, execution);
  }

  return [...executions.values()];
}
