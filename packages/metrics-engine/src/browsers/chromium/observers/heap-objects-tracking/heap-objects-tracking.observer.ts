import type CDP from 'chrome-remote-interface';
import type Protocol from 'devtools-protocol';
import {
  type Metric,
  type ObserverOptions,
  enhanceGarbageCollectionPlugin,
  Logger,
} from '@test-metrics/core';
import {
  type ChromiumMetricObserver,
} from '../../../../types/observers.interfaces';
import {
  nativeChromiumPlugins,
} from '../../plugins';

/**
 * Tracks the heap allocations between the start and the stop of a test or step and writes them into a file
 */
export class HeapObjectsTrackingObserver implements ChromiumMetricObserver {
  public readonly name = 'heapObjectsTracking';
  public readonly plugins = [
    nativeChromiumPlugins.heapProfilerDomainPlugin,
  ];

  /**
   * Options to call `HeapProfiler.startTrackingHeapObjects` which are mandatory to collect
   *
   * @private
   */
  private readonly startTrackingHeapObjectsOptions: Protocol.HeapProfiler.StartTrackingHeapObjectsRequest = {
    trackAllocations: true,
  };

  constructor(protected options?: ObserverOptions) {
    enhanceGarbageCollectionPlugin(nativeChromiumPlugins.heapGarbageCollectorPlugin, this, this.options);
  }

  /**
   * @inheritdoc
   */
  public async onStart(_accumulator: Metric, developmentTools: CDP.Client): Promise<void> {
    try {
      await developmentTools.HeapProfiler.startTrackingHeapObjects(this.startTrackingHeapObjectsOptions);
    } catch (error) {
      throw new Error('HeapProfiler.startTrackingHeapObjects command failed', {cause: error});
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
    const subscriptions: Array<() => void> = [];
    const chunks: string[] = [];

    try {
      subscriptions.push(this.listenForNextChunk(developmentTools, chunks));
      await this.stopTrackingHeapObjects(developmentTools);
      accumulator['heapObjectsTracking'] = chunks.join('');
    } catch (error) {
      Logger.warning('Heap objects tracking could not be stopped', String(error));
    } finally {
      for (const subscription of subscriptions) {
        subscription();
      }
    }
  }

  /**
   * Wrapper for `HeapProfiler.addHeapSnapshotChunk` and report response continuously
   */
  private listenForNextChunk(client: CDP.Client, chunkAggregation: string[]) {
    const unsubscribe = client.HeapProfiler.addHeapSnapshotChunk(cdpResponse => {
      chunkAggregation.push(cdpResponse.chunk);
    });

    return unsubscribe;
  }

  private async stopTrackingHeapObjects(developmentTools: CDP.Client): Promise<void> {
    try {
      await developmentTools.HeapProfiler.stopTrackingHeapObjects({});
    } catch (error) {
      throw new Error('HeapProfiler.stopSampling command failed', {cause: error});
    }
  }
}
