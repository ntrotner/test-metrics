import {
  type Metric,
} from '.';

/**
 * Metric and tests or steps a budget rule applies to
 */
type BudgetRuleScope = {
  /**
   * Metric key to evaluate, e.g. 'largestContentfulPaint' or 'JSHeapUsedSize'
   */
  metric: string;

  /**
   * Glob pattern (supports `*` and `?`) matched against the name of the test or step.
   * Defaults to `'*'`.
   */
  namePattern?: string | undefined;

  /**
   * - `each` (default): every execution of a test or step is checked
   * - `median`, `mean`, `min`, `max` or a percentile from `p0` to `p100`, e.g. `p75`, `p95` or `p99.9`: the values of all
   *   executions of the same test or step, e.g. with `repeatEach`, are condensed first, so a single noisy execution doesn't fail the run
   */
  aggregate?: BudgetAggregate | undefined;
};

/**
 * Budget rule with fixed limits
 */
export type StaticBudgetRule = BudgetRuleScope & {
  /**
   * Fail if any matching value is greater than this. At least one of `max`/`min` is required.
   */
  max?: number;

  /**
   * Fail if any matching value is less than this. At least one of `max`/`min` is required.
   */
  min?: number;

  /**
   * Static and relative limits are separate rules
   */
  relative?: never;
};

/**
 * Allowed relative difference from the baseline, as fractions, e.g. `0.1` for 10%
 */
export type RelativeBudgetLimits = {
  /**
   * Fail if a value is greater than the baseline by more than this fraction. At least one of `max`/`min` is required.
   */
  max?: number;

  /**
   * Fail if a value is less than the baseline by more than this fraction. At least one of `max`/`min` is required.
   */
  min?: number;
};

/**
 * Budget rule with limits relative to the baseline of previous runs, which the comparison presenter resolves
 */
export type RelativeBudgetRule = BudgetRuleScope & {
  relative: RelativeBudgetLimits;

  /**
   * Static and relative limits are separate rules
   */
  max?: never;

  /**
   * Static and relative limits are separate rules
   */
  min?: never;
};

/**
 * A single budget rule checked against the final ("onStop") metrics.
 * Values are compared in the native unit of the metric, as emitted in `stopMetrics[].metric`.
 */
export type BudgetRule = StaticBudgetRule | RelativeBudgetRule;

/**
 * Percentile from `p0` to `p100` of the executions of a test or step, e.g. `p95` or `p99.9`
 */
export type BudgetPercentile = `p${number}`;

/**
 * How the values of the executions of a test or step are condensed before checking a budget
 */
export type BudgetAggregate = 'each' | 'median' | 'mean' | 'min' | 'max' | BudgetPercentile;

/**
 * Performance budgets enforced at the end of the run
 */
export type BudgetOptions = {
  rules: BudgetRule[];

  /**
   * 'fail' (default) fails the run when any rule is violated, 'warn' only logs the violation
   */
  onViolation?: 'fail' | 'warn' | undefined;

  /**
   * 'warn' (default) only logs a rule that checked nothing, 'fail' also fails the run, whatever `onViolation` says.
   * Partly unchecked rules never fail the run, and neither does an unchecked rule in a sharded run (`--shard`), whose
   * other shards may check it. A run filtered to some tests, e.g. with `--grep`, can fail on the rules of the others.
   */
  onUnchecked?: 'warn' | 'fail' | undefined;

  /**
   * 'auto' (default) also writes each violation, skipped and unchecked rule as a GitHub Actions annotation when
   * `GITHUB_ACTIONS` is `'true'`, `false` never does
   */
  annotate?: 'auto' | false | undefined;
};

/**
 * Final metrics of a test or step retained for budget evaluation
 */
export type BudgetSample = {
  name: string;

  /**
   * Name of the test the sample belongs to, identical for all repeats of a test
   */
  testName?: string | undefined;
  metric: Metric;
};

/**
 * Test or step that budgets are checked for, shared by all its executions
 */
export type BudgetIdentity = Pick<BudgetSample, 'name' | 'testName'>;

/**
 * One stopped run of a test or step with the budget metrics of all its observers. Repeats and retries are executions of their own.
 */
export type BudgetExecution = BudgetIdentity & {
  /**
   * Final metrics, empty if nothing the budgets refer to was measured
   */
  metrics: Metric[];
};

/**
 * Baseline of a relative budget rule, for the whole rule or for a single test or step with `aggregate: 'each'`
 */
export type BudgetBaseline = {
  /**
   * Test or step of the baseline with `aggregate: 'each'`, absent for the whole rule
   */
  identity?: BudgetIdentity;

  /**
   * Median of the baseline runs, undefined with less usable runs than required
   */
  value?: number | undefined;

  /**
   * Amount of previous runs with a usable value
   */
  runs: number;
};

/**
 * Baselines of a relative budget rule, resolved from the history of previous runs
 */
export type BudgetRuleResolution = {
  /**
   * Measurement conditions of the current run, which the baselines were selected for
   */
  condition: string;

  /**
   * Amount of usable runs a baseline requires, undefined if no presenter resolved baselines
   */
  minBaselineRuns?: number;
  baselines: BudgetBaseline[];

  /**
   * Why no baseline was resolved at all, e.g. without a presenter that resolves baselines
   */
  reason?: string;
};

/**
 * What a presenter needs to resolve the baselines of relative budget rules
 */
export type BudgetResolutionInput = {
  rules: BudgetRule[];

  /**
   * Final metrics of the current run, which the rules are checked against
   */
  samples: BudgetSample[];

  /**
   * Measurement conditions of the current run, `unthrottled` without throttling
   */
  condition: string;
};

/**
 * Relative budget rule, or a test or step of it, that was not checked for lack of a baseline
 */
export type BudgetSkip = {
  metric: string;
  namePattern: string;
  aggregate?: BudgetAggregate | undefined;
  relative: RelativeBudgetLimits;

  /**
   * Test or step without a baseline with `aggregate: 'each'`, absent if the whole rule was skipped
   */
  name?: string | undefined;
  testName?: string | undefined;
  condition: string;

  /**
   * Amount of previous runs with a usable value
   */
  baselineRuns: number;

  /**
   * Amount of usable runs a baseline requires, undefined if no presenter resolved baselines
   */
  minBaselineRuns?: number | undefined;
  reason?: string | undefined;
};

/**
 * Why a budget rule checked nothing:
 * - `no-match`: no measured test or step has a name that matches the pattern
 * - `never-measured`: the matching tests and steps never measured the metric
 * - `non-numeric`: every measured value was no finite number
 */
export type BudgetUncheckedReason = 'no-match' | 'never-measured' | 'non-numeric';

/**
 * Why a budget rule did not check everything it matches: it checked nothing, or some executions of a test or step had
 * a value and others none
 */
export type BudgetUncheckedDetails = {
  kind: 'unchecked';
  reason: BudgetUncheckedReason;
} | {
  kind: 'partly-unchecked';

  /**
   * Amount of executions of the affected tests and steps, with and without a value
   */
  executions: number;

  /**
   * Amount of these executions without a value
   */
  uncheckedExecutions: number;

  /**
   * Every affected test or step, in the order they were first measured
   */
  identities: BudgetIdentity[];
};

/**
 * Budget rule that checked nothing, or only part of the executions of a test or step
 */
export type BudgetUnchecked = BudgetUncheckedDetails & {
  metric: string;
  namePattern: string;
  aggregate?: BudgetAggregate | undefined;
};

/**
 * Baseline a relative budget violation was checked against
 */
export type RelativeBudgetDetails = {
  /**
   * Median of the baseline runs
   */
  baseline: number;

  /**
   * Allowed relative difference from the baseline, as a fraction
   */
  allowed: number;

  /**
   * Relative difference of the actual value from the baseline, undefined for a baseline of 0
   */
  change?: number | undefined;
  condition: string;
  baselineRuns: number;
};

/**
 * Rule violation found during budget evaluation
 */
export type BudgetViolation = {
  metric: string;

  /**
   * Name of the test or step that violated the rule
   */
  name: string;
  actual: number;
  limit: number;
  direction: 'max' | 'min';
  unit?: string;

  /**
   * How the values were condensed, if not checked per execution
   */
  aggregate?: Exclude<BudgetAggregate, 'each'>;

  /**
   * Amount of executions the aggregate is based on
   */
  executions?: number;

  /**
   * Baseline of a relative rule, absent for static rules
   */
  relative?: RelativeBudgetDetails;
};

/**
 * Result of checking the budget rules
 */
export type BudgetEvaluation = {
  violations: BudgetViolation[];

  /**
   * Relative rules, or their tests and steps, that were not checked for lack of a baseline
   */
  skipped: BudgetSkip[];

  /**
   * Rules that checked nothing or only part of the executions, empty when everything was checked and absent if the coverage was not determined
   */
  unchecked?: BudgetUnchecked[];
};
