import {
  type BudgetSample,
  type ResultAccumulator,
  stepEntriesOf,
} from '@test-metrics/core';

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
    metric: Object.fromEntries(budgetMetrics
      .filter(key => Object.hasOwn(targetMetric.metric, key))
      .map(key => [key, targetMetric.metric[key]])),
  })));
}
