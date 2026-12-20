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
 * Every metric of the CDP Performance domain, e.g. `JSHeapUsedSize`, `TaskDuration` and `LayoutCount`
 */
export class AllPerformanceMetricsObserver extends SnapshotObserver implements ChromiumMetricObserver {
  public readonly name = 'allPerformanceMetrics';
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

        if (cdpResponse.metrics.length === 0) {
          resolve(false);
          return;
        }

        Object.assign(
          accumulator,
          Object.fromEntries(cdpResponse.metrics.map(metric => [metric.name, metric.value])),
        );
        resolve(true);
      });
    });
  }
}

