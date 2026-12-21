import {
  describe,
  expect,
  it,
} from 'vitest';
import * as publicApi from '.';

describe('Public API', () => {
  it('should export the values of before the workspace split and the shard merge', () => {
    // Exports before the workspace split, which must not change, and the shard merge
    expect(Object.keys(publicApi).toSorted()).toStrictEqual([
      'HookOrderToMeasurementOffsetOrder',
      'HookOrderToMeasurementOrder',
      'HookOrderToMetricOrder',
      'MergeShardsError',
      'default',
      'defaultDebuggingPort',
      'defaultOptions',
      'hookOrder',
      'hooks',
      'mergeShards',
      'nativeChromiumObservers',
      'nativeChromiumPlugins',
      'nativePresenters',
      'networkPresetNames',
      'stepCategories',
      'supportedBrowsers',
      'testCaseParent',
    ]);
  });

  it('should export defined values', () => {
    for (const [name, value] of Object.entries(publicApi)) {
      expect([name, value]).not.toStrictEqual([name, undefined]);
    }
  });
});
