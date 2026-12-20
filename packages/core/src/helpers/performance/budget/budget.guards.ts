import {
  type BudgetRule,
  type RelativeBudgetRule,
} from '../../../types';
import {
  namedAggregates,
} from './budget.consts';
import {
  type NamedAggregate,
} from './budget.interfaces';

/**
 * Whether an aggregate is one of the named aggregates, else it's a percentile
 *
 * @param aggregate aggregate of a budget rule
 */
export function isNamedAggregate(aggregate: string): aggregate is NamedAggregate {
  return Object.hasOwn(namedAggregates, aggregate);
}

/**
 * Whether a rule is checked against the baseline of previous runs instead of fixed limits
 *
 * @param rule a rule from the budget options
 */
export function isRelativeBudgetRule(rule: BudgetRule): rule is RelativeBudgetRule {
  return rule.relative !== undefined;
}
