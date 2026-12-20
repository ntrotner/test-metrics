import type CDP from 'chrome-remote-interface';
import {
  type Metric,
  type ObserverOptions,
  enhanceGarbageCollectionPlugin,
} from '@test-metrics/core';
import {
  type ChromiumMetricObserver,
} from '../../../../types/observers.interfaces';
import {
  SnapshotObserver,
} from '../../../../helpers/performance/snapshot-observer';
import {
  nativeChromiumPlugins,
} from '../../plugins';

/**
 * JS heap a page has allocated, from the CDP Performance domain
 */
export class TotalJsHeapSizeObserver extends SnapshotObserver implements ChromiumMetricObserver {
  public readonly name = 'totalJsHeapSize';
  public readonly chromiumCompatibleName = 'JSHeapTotalSize';
  public readonly plugins = [
    nativeChromiumPlugins.performanceDomainPlugin,
  ];

  constructor(protected options?: ObserverOptions) {
    super();
    enhanceGarbageCollectionPlugin(nativeChromiumPlugins.heapGarbageCollectorPlugin, this, this.options);
  }

  /**
   * @inheritdoc
   */
  protected async measure(accumulator: Metric, client: CDP.Client): Promise<boolean> {
    return new Promise<boolean>(resolve => {
      client.send('Performance.getMetrics', (error, cdpResponse) => {
        if (!cdpResponse || !('metrics' in cdpResponse) || Boolean(error)) {
          resolve(false);
          return;
        }

        const foundMetric = cdpResponse.metrics.find(metricResponse => metricResponse.name === this.chromiumCompatibleName);
        if (!foundMetric) {
          resolve(false);
          return;
        }

        Object.assign(accumulator, {[this.name]: foundMetric.value});
        resolve(true);
      });
    });
  }
}
