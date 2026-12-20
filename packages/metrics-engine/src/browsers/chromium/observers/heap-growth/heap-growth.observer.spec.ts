/* eslint-disable @typescript-eslint/naming-convention -- mirrors the CDP client, its metric names and the heap snapshot format */
import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  ChromiumCDPFixture,
} from '../../chromium.client.fixture';
import {
  nativeChromiumPlugins,
} from '../../plugins';
import {
  nativeChromiumObservers,
} from '..';

describe('Memory leak observers', () => {
  describe('heapGrowth', () => {
    const clientWith = (...values: Array<Record<string, number>>) => {
      const cdp = new ChromiumCDPFixture();
      for (const metrics of values) {
        cdp.Performance.getMetrics.mockResolvedValueOnce({metrics: Object.entries(metrics).map(([name, value]) => ({name, value}))});
      }

      return cdp.client;
    };

    it('should report the growth between start and stop after garbage collection', async () => {
      const observer = new nativeChromiumObservers.heapGrowth();
      const client = clientWith(
        {
          JSHeapUsedSize: 1000, Nodes: 50, JSEventListeners: 10, Documents: 1, LayoutCount: 3,
        },
        {
          JSHeapUsedSize: 5000, Nodes: 80, JSEventListeners: 9, Documents: 2,
        },
      );
      const accumulator: Record<string, string | number> = {};

      expect(observer.plugins).toStrictEqual([
        nativeChromiumPlugins.performanceDomainPlugin, nativeChromiumPlugins.heapProfilerDomainPlugin, nativeChromiumPlugins.heapGarbageCollectorPlugin,
      ]);
      await observer.onStart({}, client);
      await observer.onSampling({}, client);
      await observer.onStop(accumulator, client);

      expect(accumulator).toStrictEqual(expect.objectContaining({
        heapGrowthBytes: 4000, nodeGrowth: 30, listenerGrowth: -1, documentGrowth: 1,
      }));
      expect(accumulator).not.toHaveProperty('layoutCount');
    });

    it('should report nothing without a start of the target', async () => {
      const accumulator = {};

      await new nativeChromiumObservers.heapGrowth().onStop(accumulator, clientWith({JSHeapUsedSize: 1}));

      expect(accumulator).toStrictEqual({});
    });
  });
});
