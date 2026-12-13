import {
  type BudgetBaseline,
  type BudgetIdentity,
  type BudgetResolutionInput,
  type BudgetRuleResolution,
  type BudgetSample,
  type RelativeBudgetRule,
  aggregateValues,
  budgetIdentityKey,
  groupBudgetSamples,
  isRelativeBudgetRule,
  median,
  unthrottledDescription,
} from '@test-metrics/core';
import {
  type ComparisonReport,
  type EntitySummary,
  type RunSummary,
} from './comparison.interfaces';

/**
 * Amount of runs a baseline is based on
 */
type BaselineSettings = Pick<ComparisonReport['settings'], 'baselineWindow' | 'minBaselineRuns'>;

/**
 * Test or step of an entity, named like the budget samples of the reporter
 *
 * @param entity test or step of a run
 */
function identityOf(entity: EntitySummary): BudgetIdentity {
  return {name: entity.kind === 'test' ? entity.testName : entity.stepName ?? '', testName: entity.testName};
}

/**
 * Final values of a run as budget samples, so they are grouped like the samples of the current run
 *
 * @param run summary of a previous run
 * @param metric metric of the rule
 */
function samplesOf(run: RunSummary, metric: string): BudgetSample[] {
  return Object.values(run.entities).flatMap(entity => (entity.finalMetrics?.[metric] ?? [])
    .map(value => ({...identityOf(entity), metric: {[metric]: value}})));
}

/**
 * Median of the values of the latest usable runs, if there are enough of them
 *
 * @param valuesPerRun value of every run, newest first, undefined if the run has none
 * @param settings amount of runs a baseline is based on
 */
function baselineOf(valuesPerRun: Array<number | undefined>, settings: BaselineSettings): Pick<BudgetBaseline, 'value' | 'runs'> {
  const usable = valuesPerRun.filter((value): value is number => value !== undefined && Number.isFinite(value)).slice(0, settings.baselineWindow);
  return {value: usable.length >= settings.minBaselineRuns ? median(usable) : undefined, runs: usable.length};
}

/**
 * Baselines of a relative rule: per test or step with `aggregate: 'each'`, otherwise one for the whole rule
 *
 * @param rule budget rule with relative limits
 * @param runs comparable previous runs, newest first
 * @param samples final metrics of the current run
 * @param settings amount of runs a baseline is based on
 */
function resolveRule(rule: RelativeBudgetRule, runs: RunSummary[], samples: BudgetSample[], settings: BaselineSettings): BudgetBaseline[] {
  const groupsPerRun = runs.map(run => groupBudgetSamples(samplesOf(run, rule.metric), rule) ?? []);
  const aggregate = rule.aggregate ?? 'each';
  if (aggregate !== 'each') {
    // Like the checked value, the aggregate of all matching values of a run
    return [baselineOf(groupsPerRun.map(groups => {
      const values = groups.flatMap(group => group.values);
      return values.length > 0 ? aggregateValues(values, aggregate) : undefined;
    }), settings)];
  }

  return (groupBudgetSamples(samples, rule) ?? []).map(({identity}) => {
    const key = budgetIdentityKey(identity);
    // Repeats and steps of the same name within a run are condensed first, so a single run doesn't dominate
    const valuesPerRun = groupsPerRun.map(groups => {
      const values = groups.find(group => budgetIdentityKey(group.identity) === key)?.values;
      return values ? median(values) : undefined;
    });
    return {identity, ...baselineOf(valuesPerRun, settings)};
  });
}

/**
 * Resolve the baselines of the relative budget rules from previous runs under the same conditions as the current run
 *
 * @param history previous runs
 * @param input rules, final metrics and conditions of the current run
 * @param settings amount of runs a baseline is based on
 * @returns one entry per rule, undefined for static rules
 */
export function resolveBudgetBaselines(history: RunSummary[], input: BudgetResolutionInput, settings: BaselineSettings): Array<BudgetRuleResolution | undefined> {
  const runs = history
    .filter(run => (run.conditions ?? unthrottledDescription) === input.condition)
    .toSorted((a, b) => b.startedAt - a.startedAt);

  return input.rules.map(rule => isRelativeBudgetRule(rule)
    ? {condition: input.condition, minBaselineRuns: settings.minBaselineRuns, baselines: resolveRule(rule, runs, input.samples, settings)}
    : undefined);
}
