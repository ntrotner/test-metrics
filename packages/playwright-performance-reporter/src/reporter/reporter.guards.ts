import {
  type BudgetRuleResolution,
} from '@test-metrics/core';

/**
 * Whether a presenter returned usable baselines for a rule
 *
 * @param value entry returned by the presenter
 */
export function isBudgetRuleResolution(value: unknown): value is BudgetRuleResolution {
  return typeof value === 'object' && value !== null && 'condition' in value && typeof value.condition === 'string'
    && 'baselines' in value && Array.isArray(value.baselines);
}
