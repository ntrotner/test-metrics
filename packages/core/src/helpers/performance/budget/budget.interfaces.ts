import {
  type BudgetAggregate,
  type BudgetIdentity,
  type BudgetPercentile,
  type BudgetViolation,
  type RelativeBudgetDetails,
} from '../../../types';

/**
 * Aggregates that are no percentile
 */
export type NamedAggregate = Exclude<BudgetAggregate, 'each' | BudgetPercentile>;

/**
 * Numeric values of a metric of all executions of a test or step
 */
export type BudgetGroup = {
  identity: BudgetIdentity;
  values: number[];
};

/**
 * Value of a test or step that is checked against the limits
 */
export type CheckedValue = Pick<BudgetViolation, 'actual' | 'aggregate' | 'executions'>;

/**
 * Limit of a budget rule in one direction
 */
export type Bound = Pick<BudgetViolation, 'direction' | 'limit'> & {
  relative?: Omit<RelativeBudgetDetails, 'change'>;
};

/**
 * Baseline a relative rule is checked against
 */
export type ResolvedBaseline = Pick<RelativeBudgetDetails, 'baseline' | 'condition' | 'baselineRuns'>;

/**
 * Severity of a GitHub Actions annotation, the name of its workflow command
 */
type GithubAnnotationLevel = 'error' | 'warning' | 'notice';

/**
 * Annotation of a GitHub Actions run, written as a workflow command to stdout
 */
export type GithubAnnotation = {
  level: GithubAnnotationLevel;
  title: string;
  message: string;
};
