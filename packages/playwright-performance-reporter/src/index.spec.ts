import {
  describe,
  expect,
  it,
} from 'vitest';
import * as publicApi from '.';

describe('Public API', () => {
  it('should export the same values as before the workspace split', () => {
    // Exports before the workspace split, which must not change, and the ones added since
    expect(Object.keys(publicApi).toSorted()).toStrictEqual([
      'HookOrderToMeasurementOffsetOrder',
      'HookOrderToMeasurementOrder',
      'HookOrderToMetricOrder',
      'MergeShardsError',
      'default',
      'defaultDebuggingPort',
      'defaultOptions',
      'gitBranchHistoryStore',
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
