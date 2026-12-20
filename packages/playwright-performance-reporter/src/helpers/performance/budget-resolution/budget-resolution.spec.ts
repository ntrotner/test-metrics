import {
  type BudgetRule,
} from '@test-metrics/core';
import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  resolutionsFor,
} from '.';

describe('resolutionsFor', () => {
  const rules: BudgetRule[] = [
    {metric: 'usedJsHeapSize', max: 1},
    {metric: 'usedJsHeapSize', relative: {max: 0.5}},
    {metric: 'totalBlockingTime', relative: {max: 0.5}},
  ];
  const fallback = {condition: 'unthrottled', reason: 'No baseline was resolved'};

  it('should keep a valid resolution of a relative rule and skip static rules', () => {
    const resolved = {condition: 'unthrottled', baselines: []};

    expect(resolutionsFor(rules, [undefined, resolved, 'invalid'], fallback)).toStrictEqual([
      undefined,
      resolved,
      {condition: 'unthrottled', baselines: [], reason: 'No baseline was resolved'},
    ]);
  });

  it('should fall back for every relative rule when the resolutions are no list', () => {
    expect(resolutionsFor(rules, undefined, fallback)).toStrictEqual([
      undefined,
      {condition: 'unthrottled', baselines: [], reason: 'No baseline was resolved'},
      {condition: 'unthrottled', baselines: [], reason: 'No baseline was resolved'},
    ]);
  });
});
