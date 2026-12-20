import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  isBudgetRuleResolution,
} from './reporter.guards';

describe('Reporter guards', () => {
  describe('isBudgetRuleResolution', () => {
    it('should accept a condition with baselines', () => {
      expect(isBudgetRuleResolution({condition: 'unthrottled', baselines: []})).toBe(true);
      expect(isBudgetRuleResolution({condition: 'unthrottled', baselines: [{runId: 'a', value: 1}], reason: 'ok'})).toBe(true);
    });

    it.each([
      ['null', null],
      ['a string', 'unthrottled'],
      ['a missing condition', {baselines: []}],
      ['a numeric condition', {condition: 1, baselines: []}],
      ['missing baselines', {condition: 'unthrottled'}],
      ['baselines that are not a list', {condition: 'unthrottled', baselines: {}}],
    ])('should reject %s', (_, value) => {
      expect(isBudgetRuleResolution(value)).toBe(false);
    });
  });
});
