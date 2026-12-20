import {
  type BudgetRule,
  type BudgetRuleResolution,
  isRelativeBudgetRule,
} from '@test-metrics/core';
import {
  isBudgetRuleResolution,
} from '../../../reporter/reporter.guards';

/**
 * Resolution of every rule as a presenter returned it, or the fallback for a relative rule it did not resolve
 *
 * @param rules budget rules from the options
 * @param resolutions what the presenter returned, one entry per rule
 * @param fallback condition of the run and why the rule has no baseline
 * @returns one entry per rule, undefined for static rules
 */
export function resolutionsFor(rules: BudgetRule[], resolutions: unknown, fallback: {condition: string; reason: string}): Array<BudgetRuleResolution | undefined> {
  return rules.map((rule, index): BudgetRuleResolution | undefined => {
    if (!isRelativeBudgetRule(rule)) {
      return undefined;
    }

    const resolution: unknown = Array.isArray(resolutions) ? resolutions[index] : undefined;
    return isBudgetRuleResolution(resolution) ? resolution : {condition: fallback.condition, baselines: [], reason: fallback.reason};
  });
}
