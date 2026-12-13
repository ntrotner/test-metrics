import {
  type BudgetAggregate,
  type BudgetEvaluation,
  type BudgetIdentity,
  type BudgetPercentile,
  type BudgetRule,
  type BudgetRuleResolution,
  type BudgetSample,
  type BudgetSkip,
  type BudgetViolation,
  type RelativeBudgetDetails,
  type RelativeBudgetRule,
  type StaticBudgetRule,
} from '../../../types';
import {
  Logger,
} from '../../platform/logger';
import {
  median,
  metricUnit,
  percentile,
} from '../statistics';

/**
 * Convert a glob pattern with `*` and `?` wildcards into an anchored regular expression
 *
 * @param pattern glob pattern
 */
export function globToRegExp(pattern: string): RegExp {
  const source = pattern
    .replaceAll(/[.+^${}()|[\]\\]/g, String.raw`\$&`)
    .replaceAll('*', '.*')
    .replaceAll('?', '.');

  return new RegExp(`^${source}$`, 's');
}

/**
 * Aggregates that are no percentile
 */
type NamedAggregate = Exclude<BudgetAggregate, 'each' | BudgetPercentile>;

/**
 * Ways to condense the values of the executions of a test or step, by aggregate that is no percentile
 */
const namedAggregators: Record<NamedAggregate, (values: number[]) => number> = {
  median,
  mean: values => values.reduce((total, value) => total + value, 0) / values.length,
  min: values => Math.min(...values),
  max: values => Math.max(...values),
};

/**
 * Whether an aggregate is one of the named aggregates, else it's a percentile
 *
 * @param aggregate aggregate of a budget rule
 */
function isNamedAggregate(aggregate: string): aggregate is NamedAggregate {
  return Object.hasOwn(namedAggregators, aggregate);
}

/**
 * Fraction of a percentile aggregate, e.g. 0.9 for `p90`, or undefined if it's no percentile from `p0` to `p100`
 *
 * @param aggregate aggregate of a budget rule
 */
function percentileFraction(aggregate: string): number | undefined {
  const value = Number(/^p(\d{1,3}(?:\.\d+)?)$/.exec(aggregate)?.[1] ?? Number.NaN);
  return value >= 0 && value <= 100 ? value / 100 : undefined;
}

/**
 * Condense the values of the executions of a test or step
 *
 * @param values values of all executions
 * @param aggregate how to condense
 */
export function aggregateValues(values: number[], aggregate: Exclude<BudgetAggregate, 'each'>): number {
  if (isNamedAggregate(aggregate)) {
    return namedAggregators[aggregate](values);
  }

  const fraction = percentileFraction(aggregate);
  if (fraction === undefined) {
    throw new Error(`Invalid aggregate "${aggregate}": a percentile must be from p0 to p100`);
  }

  return percentile(values, fraction);
}

/**
 * Whether a rule is checked against the baseline of previous runs instead of fixed limits
 *
 * @param rule budget rule
 */
export function isRelativeBudgetRule(rule: BudgetRule): rule is RelativeBudgetRule {
  return rule.relative !== undefined;
}

/**
 * Throw on fixed limits that can never be evaluated meaningfully
 *
 * @param rule budget rule with fixed limits
 */
function validateStaticBounds(rule: StaticBudgetRule): void {
  if (rule.max === undefined && rule.min === undefined) {
    throw new Error(`Invalid budget rule for "${rule.metric}": at least one of "max" or "min" is required`);
  }

  for (const bound of [rule.max, rule.min]) {
    if (bound !== undefined && !Number.isFinite(bound)) {
      throw new Error(`Invalid budget rule for "${rule.metric}": "max" and "min" must be finite numbers`);
    }
  }

  if (rule.max !== undefined && rule.min !== undefined && rule.max < rule.min) {
    throw new Error(`Invalid budget rule for "${rule.metric}": "max" must not be less than "min"`);
  }
}

/**
 * Throw on relative limits that can never be evaluated meaningfully
 *
 * @param rule budget rule with relative limits
 */
function validateRelativeBounds(rule: RelativeBudgetRule): void {
  if (rule.max !== undefined || rule.min !== undefined) {
    throw new Error(`Invalid budget rule for "${rule.metric}": static "max"/"min" and "relative" are separate rules`);
  }

  const {relative} = rule;
  if (typeof relative !== 'object' || relative === null || Array.isArray(relative)) {
    throw new TypeError(`Invalid budget rule for "${rule.metric}": "relative" must be an object with "max" and/or "min"`);
  }

  if (relative.max === undefined && relative.min === undefined) {
    throw new Error(`Invalid budget rule for "${rule.metric}": "relative" requires at least one of "max" or "min"`);
  }

  for (const bound of [relative.max, relative.min]) {
    if (bound !== undefined && !(Number.isFinite(bound) && bound >= 0)) {
      throw new Error(`Invalid budget rule for "${rule.metric}": "relative.max" and "relative.min" must be finite, non-negative fractions`);
    }
  }
}

/**
 * Throw on budget rules that can never be evaluated meaningfully
 *
 * @param rules budget rules from the options
 */
export function validateBudgetRules(rules: BudgetRule[]): void {
  if (!Array.isArray(rules)) {
    throw new TypeError('Invalid budgets: "rules" must be an array');
  }

  for (const rule of rules) {
    if (typeof rule.metric !== 'string' || rule.metric.trim() === '') {
      throw new Error('Invalid budget rule: "metric" must be a non-empty string');
    }

    if (isRelativeBudgetRule(rule)) {
      validateRelativeBounds(rule);
    } else {
      validateStaticBounds(rule);
    }

    const {aggregate} = rule;
    if (aggregate !== undefined && aggregate !== 'each' && !isNamedAggregate(aggregate) && percentileFraction(aggregate) === undefined) {
      throw new Error(`Invalid budget rule for "${rule.metric}": "aggregate" must be one of each, ${Object.keys(namedAggregators).join(', ')} or a percentile from p0 to p100, e.g. p95`);
    }
  }
}

/**
 * Key of a test or step, shared by all its executions
 *
 * @param identity test or step
 */
export function budgetIdentityKey(identity: BudgetIdentity): string {
  return `${identity.testName ?? ''}|${identity.name}`;
}

/**
 * Numeric values of a metric of all executions of a test or step
 */
export type BudgetGroup = {
  identity: BudgetIdentity;
  values: number[];
};

/**
 * Group the values of the samples a rule applies to by their test or step
 *
 * @param samples final metrics of all tests and steps
 * @param rule metric and name pattern of a budget rule
 * @param onNonNumeric called for a sample whose value is no finite number
 * @returns the groups, or undefined if no sample measured the metric
 */
export function groupBudgetSamples(
  samples: BudgetSample[],
  rule: Pick<BudgetRule, 'metric' | 'namePattern'>,
  onNonNumeric?: (sample: BudgetSample) => void,
): BudgetGroup[] | undefined {
  const namePattern = globToRegExp(rule.namePattern ?? '*');
  let measured = false;
  const groups = new Map<string, BudgetGroup>();

  for (const sample of samples) {
    if (!namePattern.test(sample.name) || !Object.hasOwn(sample.metric, rule.metric)) {
      continue;
    }

    measured = true;
    const actual = sample.metric[rule.metric];
    if (typeof actual !== 'number' || !Number.isFinite(actual)) {
      onNonNumeric?.(sample);
      continue;
    }

    const identity = {name: sample.name, testName: sample.testName};
    const key = budgetIdentityKey(identity);
    const group = groups.get(key) ?? {identity, values: []};
    group.values.push(actual);
    groups.set(key, group);
  }

  return measured ? [...groups.values()] : undefined;
}

/**
 * Value of a test or step that is checked against the limits
 */
type CheckedValue = Pick<BudgetViolation, 'actual' | 'aggregate' | 'executions'>;

/**
 * Limit of a budget rule in one direction
 */
type Bound = Pick<BudgetViolation, 'direction' | 'limit'> & {
  relative?: Omit<RelativeBudgetDetails, 'change'>;
};

/**
 * Baseline a relative rule is checked against
 */
type ResolvedBaseline = Pick<RelativeBudgetDetails, 'baseline' | 'condition' | 'baselineRuns'>;

/**
 * Values of a test or step that are checked, every execution or their aggregate
 *
 * @param values values of all executions
 * @param aggregate how to condense
 */
function checkedValuesOf(values: number[], aggregate: BudgetAggregate): CheckedValue[] {
  return aggregate === 'each'
    ? values.map(actual => ({actual}))
    : [{actual: aggregateValues(values, aggregate), aggregate, executions: values.length}];
}

/**
 * Fixed limits of a rule
 *
 * @param rule budget rule with fixed limits
 */
function staticBoundsOf(rule: StaticBudgetRule): Bound[] {
  return [
    ...(rule.max === undefined ? [] : [{direction: 'max' as const, limit: rule.max}]),
    ...(rule.min === undefined ? [] : [{direction: 'min' as const, limit: rule.min}]),
  ];
}

/**
 * Limit that is the allowed relative difference away from the baseline, 0 for a baseline of 0
 *
 * @param baseline median of the baseline runs
 * @param allowed allowed relative difference, as a fraction
 * @param direction whether the limit is an upper or lower bound
 */
export function relativeLimit(baseline: number, allowed: number, direction: 'max' | 'min'): number {
  const difference = Math.abs(baseline) * allowed;
  return direction === 'max' ? baseline + difference : baseline - difference;
}

/**
 * Relative difference of a value from the baseline, undefined for a baseline of 0
 *
 * @param actual checked value
 * @param baseline median of the baseline runs
 */
function relativeChangeOf(actual: number, baseline: number): number | undefined {
  return baseline === 0 ? undefined : (actual - baseline) / Math.abs(baseline);
}

/**
 * Limits of a relative rule resolved from its baseline
 *
 * @param rule budget rule with relative limits
 * @param resolved baseline of the rule or the test or step
 */
function relativeBoundsOf(rule: RelativeBudgetRule, resolved: ResolvedBaseline): Bound[] {
  return (['max', 'min'] as const).flatMap(direction => {
    const allowed = rule.relative[direction];
    return allowed === undefined ? [] : [{direction, limit: relativeLimit(resolved.baseline, allowed, direction), relative: {...resolved, allowed}}];
  });
}

/**
 * Check the values of a test or step against the limits
 *
 * @param rule budget rule
 * @param group values of a test or step
 * @param bounds limits of the rule
 */
function checkGroup(rule: BudgetRule, group: BudgetGroup, bounds: Bound[]): BudgetViolation[] {
  const unit = metricUnit(rule.metric);
  return checkedValuesOf(group.values, rule.aggregate ?? 'each').flatMap(value => bounds
    .filter(bound => bound.direction === 'max' ? value.actual > bound.limit : value.actual < bound.limit)
    .map(({relative, ...bound}): BudgetViolation => ({
      metric: rule.metric,
      name: group.identity.name,
      ...bound,
      unit,
      ...value,
      ...(relative ? {relative: {...relative, change: relativeChangeOf(value.actual, relative.baseline)}} : {}),
    })));
}

/**
 * Relative rule, or a test or step of it, that is skipped for lack of a baseline
 *
 * @param rule budget rule with relative limits
 * @param resolution baselines of the rule
 * @param baselineRuns amount of usable baseline runs
 * @param identity test or step with `aggregate: 'each'`
 */
function skipOf(rule: RelativeBudgetRule, resolution: BudgetRuleResolution | undefined, baselineRuns: number, identity?: BudgetIdentity): BudgetSkip {
  return {
    metric: rule.metric,
    namePattern: rule.namePattern ?? '*',
    aggregate: rule.aggregate,
    relative: rule.relative,
    name: identity?.name,
    testName: identity?.testName,
    condition: resolution?.condition ?? 'unknown',
    baselineRuns,
    minBaselineRuns: resolution?.minBaselineRuns,
    reason: resolution ? resolution.reason : 'No baseline was resolved',
  };
}

/**
 * Check a relative rule against the baselines of its tests and steps, or of the whole rule
 *
 * @param rule budget rule with relative limits
 * @param groups values per test or step
 * @param resolution baselines of the rule
 */
function evaluateRelativeRule(rule: RelativeBudgetRule, groups: BudgetGroup[], resolution: BudgetRuleResolution | undefined): BudgetEvaluation {
  if (!resolution) {
    return {violations: [], skipped: [skipOf(rule, resolution, 0)]};
  }

  const evaluation: BudgetEvaluation = {violations: [], skipped: []};
  const perIdentity = (rule.aggregate ?? 'each') === 'each';
  const ruleBaseline = resolution.baselines.find(baseline => baseline.identity === undefined);
  if (!perIdentity && ruleBaseline?.value === undefined) {
    return {violations: [], skipped: [skipOf(rule, resolution, ruleBaseline?.runs ?? 0)]};
  }

  for (const group of groups) {
    const key = budgetIdentityKey(group.identity);
    const baseline = perIdentity
      ? resolution.baselines.find(candidate => candidate.identity !== undefined && budgetIdentityKey(candidate.identity) === key)
      : ruleBaseline;
    if (baseline?.value === undefined) {
      evaluation.skipped.push(skipOf(rule, resolution, baseline?.runs ?? 0, group.identity));
      continue;
    }

    const bounds = relativeBoundsOf(rule, {baseline: baseline.value, condition: resolution.condition, baselineRuns: baseline.runs});
    evaluation.violations.push(...checkGroup(rule, group, bounds));
  }

  return evaluation;
}

/**
 * Check the final metrics against the budget rules
 *
 * @param samples final metrics of all tests and steps
 * @param rules budget rules from the options
 * @param resolutions baselines per rule, undefined for static rules or relative rules without resolved baselines
 */
export function evaluateBudgetRules(samples: BudgetSample[], rules: BudgetRule[], resolutions: Array<BudgetRuleResolution | undefined>): BudgetEvaluation {
  const evaluation: BudgetEvaluation = {violations: [], skipped: []};

  for (const [index, rule] of rules.entries()) {
    const groups = groupBudgetSamples(samples, rule, sample => {
      Logger.warning(`Budget skipped non-numeric value of metric "${rule.metric}"`, sample.name);
    });
    if (!groups) {
      Logger.warning(`Budget metric "${rule.metric}" was never measured for tests matching "${rule.namePattern ?? '*'}"`);
      continue;
    }

    if (isRelativeBudgetRule(rule)) {
      const {violations, skipped} = evaluateRelativeRule(rule, groups, resolutions[index]);
      evaluation.violations.push(...violations);
      evaluation.skipped.push(...skipped);
      continue;
    }

    const bounds = staticBoundsOf(rule);
    evaluation.violations.push(...groups.flatMap(group => checkGroup(rule, group, bounds)));
  }

  return evaluation;
}

/**
 * Check the final metrics against the budget rules, skipping relative rules
 *
 * @param samples final metrics of all tests and steps
 * @param rules budget rules from the options
 */
export function evaluateBudgets(samples: BudgetSample[], rules: BudgetRule[]): BudgetViolation[] {
  return evaluateBudgetRules(samples, rules, []).violations;
}

/**
 * Percentage of a fraction, rounded to two decimals
 *
 * @param fraction e.g. 0.1 for 10%
 */
function percentOf(fraction: number): string {
  return `${Number((fraction * 100).toFixed(2))}%`;
}

/**
 * Baseline, allowed difference and change of a relative violation
 *
 * @param violation violation of a relative rule
 * @param relative baseline of the violation
 */
function describeRelative(violation: BudgetViolation, relative: RelativeBudgetDetails): string {
  const sign = violation.direction === 'max' ? '+' : '-';
  const change = relative.change === undefined
    ? 'undefined for a baseline of 0'
    : `${relative.change > 0 ? '+' : ''}${percentOf(relative.change)}`;
  return ` (baseline ${relative.baseline} ${sign} ${percentOf(relative.allowed)} allowed, change ${change}, median of ${relative.baselineRuns} run(s) under "${relative.condition}")`;
}

/**
 * Human readable description of a budget violation
 *
 * @param violation violation to describe
 */
export function formatBudgetViolation(violation: BudgetViolation): string {
  const operator = violation.direction === 'max' ? '>' : '<';
  const unit = violation.unit ? ` (${violation.unit})` : '';
  const relative = violation.relative ? describeRelative(violation, violation.relative) : '';

  const aggregate = violation.aggregate ? ` ${violation.aggregate} of ${violation.executions ?? 0} execution(s)` : '';
  return `Budget violation: metric "${violation.metric}"${aggregate} = ${violation.actual} ${operator} ${violation.limit}${unit}${relative} (test: "${violation.name}")`;
}

/**
 * Human readable description of a skipped relative rule
 *
 * @param skip skipped rule, or test or step
 */
export function formatBudgetSkip(skip: BudgetSkip): string {
  const aggregate = skip.aggregate && skip.aggregate !== 'each' ? ` ${skip.aggregate}` : '';
  const runs = skip.minBaselineRuns === undefined
    ? 'has no baseline'
    : `has ${skip.baselineRuns} of ${skip.minBaselineRuns} required baseline run(s)`;
  const reason = skip.reason ? `: ${skip.reason}` : '';
  const testName = skip.testName && skip.testName !== skip.name ? `${skip.testName} > ` : '';
  const scope = skip.name === undefined ? `tests: "${skip.namePattern}"` : `test: "${testName}${skip.name}"`;
  return `Budget rule skipped: metric "${skip.metric}"${aggregate} relative to the baseline ${runs} under "${skip.condition}"${reason} (${scope})`;
}
