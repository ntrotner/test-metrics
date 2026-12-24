import type CDP from 'chrome-remote-interface';
import {
  type Metric,
} from '@test-metrics/core';
import {
  type ChromiumMeasurePlugin,
  type ChromiumMetricObserver,
} from '../../../../types/observers.interfaces';

/**
 * Base of the observers that keep a buffer in the page: the start clears the buffer, so the sampling
 * and the stop read everything since the latest start
 */
export abstract class PageBufferObserver implements ChromiumMetricObserver {
  public abstract readonly name: string;
  public abstract readonly plugins: ChromiumMeasurePlugin[];

  /**
   * @inheritdoc
   */
  public async onStart(accumulator: Metric, developmentTools: CDP.Client): Promise<void> {
    await this.collect(accumulator, developmentTools, true);
  }

  /**
   * @inheritdoc
   */
  public async onSampling(accumulator: Metric, developmentTools: CDP.Client): Promise<void> {
    await this.collect(accumulator, developmentTools, false);
  }

  /**
   * @inheritdoc
   */
  public async onStop(accumulator: Metric, developmentTools: CDP.Client): Promise<void> {
    await this.collect(accumulator, developmentTools, false);
  }

  /**
   * Reads the page buffer into the accumulator
   *
   * @param accumulator the metrics of the test or step
   * @param client CDP client of the page
   * @param reset whether to clear the buffer first, on the start
   */
  protected abstract collect(accumulator: Metric, client: CDP.Client, reset: boolean): Promise<void>;
}
