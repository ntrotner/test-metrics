import {
  type BudgetExecution,
  type BudgetRule,
  type BudgetUnchecked,
  type BudgetUncheckedReason,
} from '../../../types';
import {
  globToRegExp,
} from '../budget';
import {
  uncheckedReasonDescriptions,
} from './budget-coverage.consts';

/**
 * Why a rule checked nothing, undefined if a matching execution has a finite value
 *
 * @param executions every stopped run of a test or step
 * @param rule budget rule from the options
 */
function uncheckedReasonOf(executions: BudgetExecution[], rule: BudgetRule): BudgetUncheckedReason | undefined {
  const namePattern = globToRegExp(rule.namePattern ?? '*');
  const matching = executions.filter(execution => namePattern.test(execution.name));
  if (matching.length === 0) {
    return 'no-match';
  }

  const values = matching
    .flatMap(execution => execution.metrics)
    .filter(metric => Object.hasOwn(metric, rule.metric))
    .map(metric => metric[rule.metric]);
  if (values.length === 0) {
    return 'never-measured';
  }

  return values.some(value => Number.isFinite(value)) ? undefined : 'non-numeric';
}

/**
 * Budget rules that checked nothing, so a renamed step or a removed observer can't switch a budget off unnoticed.
 * A relative rule that only lacks a baseline has values and is not among them.
 *
 * @param executions every stopped run of a test or step, also those without metrics
 * @param rules budget rules from the options
 * @returns at most one entry per rule, in the order of the rules
 */
export function uncheckedBudgetRules(executions: BudgetExecution[], rules: BudgetRule[]): BudgetUnchecked[] {
  return rules.flatMap(rule => {
    const reason = uncheckedReasonOf(executions, rule);
    return reason === undefined
      ? []
      : [{
        metric: rule.metric, namePattern: rule.namePattern ?? '*', aggregate: rule.aggregate, kind: 'unchecked', reason,
      }];
  });
}

/**
 * Human readable description of a rule that checked nothing
 *
 * @param unchecked rule without a value
 */
export function formatBudgetUnchecked(unchecked: BudgetUnchecked): string {
  const aggregate = unchecked.aggregate && unchecked.aggregate !== 'each' ? ` ${unchecked.aggregate}` : '';
  return `Budget rule unchecked: metric "${unchecked.metric}"${aggregate} of tests matching "${unchecked.namePattern}": ${uncheckedReasonDescriptions[unchecked.reason]}`;
}
