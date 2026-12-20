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
  nativeChromiumPlugins,
} from '../../plugins';

/**
 * Samples the heap allocations between the start and the stop of a test or step and writes the profile into a file
 */
export class HeapProfilerSamplingObserver implements ChromiumMetricObserver {
  public readonly name = 'heapProfilerSampling';
  public readonly plugins = [
    nativeChromiumPlugins.heapProfilerDomainPlugin,
  ];

  constructor(protected options?: ObserverOptions) {
    enhanceGarbageCollectionPlugin(nativeChromiumPlugins.heapGarbageCollectorPlugin, this, this.options);
  }

  /**
   * @inheritdoc
   */
  public async onStart(_accumulator: Metric, developmentTools: CDP.Client): Promise<void> {
    try {
      await developmentTools.HeapProfiler.startSampling({});
    } catch (error) {
      throw new Error('HeapProfiler.startSampling command failed', {cause: error});
    }
  }

  /**
   * @inheritdoc
   */
  public async onSampling(_accumulator: Metric, _developmentTools: CDP.Client): Promise<void> {}

  /**
   * @inheritdoc
   */
  public async onStop(accumulator: Metric, developmentTools: CDP.Client): Promise<void> {
    try {
      const stopSamplingResponse = await developmentTools.HeapProfiler.stopSampling();
      accumulator['heapProfilerSampling'] = JSON.stringify(stopSamplingResponse.profile);
    } catch (error) {
      throw new Error('HeapProfiler.stopSampling command failed', {cause: error});
    }
  }
}
