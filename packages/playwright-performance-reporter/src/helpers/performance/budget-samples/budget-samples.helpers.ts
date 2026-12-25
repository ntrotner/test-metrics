import {
  type BudgetExecution,
  type BudgetSample,
  type Metric,
  type ResultAccumulator,
  type TargetMetric,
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
 * The stop metrics of every stopped run among the chunks of one step id, which steps of one name share if they start
 * within the same second. A sample that measured nothing looks like a stop without metrics, so those stops only count
 * up to the starts, and once without any start.
 *
 * @param performances chunks of one test or step id, in any order
 * @returns the runs with metrics first
 */
function stopMetricsOfRuns(performances: TestPerformance[]): TargetMetric[][] {
  const stopped = performances.filter(performance => isStopped(performance)).map(({stopMetrics}) => stopMetrics);
  const measured = stopped.filter(stopMetrics => stopMetrics.length > 0);
  const starts = performances.filter(({startMeasurementOffset}) => startMeasurementOffset !== undefined).length;
  const unmeasuredRuns = Math.max(0, Math.min(stopped.length, Math.max(starts, 1)) - measured.length);
  return [...measured, ...Array.from({length: unmeasuredRuns}, () => [])];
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
 * @returns one execution per run of a test or step, with the metrics of all its observers
 */
export function budgetExecutionsOf(chunks: ResultAccumulator[], budgetMetrics: string[], testNames: Map<string, string>): BudgetExecution[] {
  const runsById = new Map<string, {name: string; testName: string | undefined; performances: TestPerformance[]}>();
  for (const {caseId, stepId, performance} of chunks.flatMap(chunk => stepEntriesOf(chunk))) {
    const key = JSON.stringify([caseId, stepId]);
    const runs = runsById.get(key) ?? {name: performance.name, testName: testNames.get(caseId), performances: []};
    runs.performances.push(performance);
    runsById.set(key, runs);
  }

  return [...runsById.values()].flatMap(({name, testName, performances}) => stopMetricsOfRuns(performances).map(stopMetrics => ({
    name,
    testName,
    metrics: stopMetrics.map(({metric}) => budgetMetricsOf(metric, budgetMetrics)),
  })));
}
