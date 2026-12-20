import type CDP from 'chrome-remote-interface';
import {
  type Metric,
} from '@test-metrics/core';
import {
  type ChromiumMeasurePlugin,
  type ChromiumMetricObserver,
} from '../../../types/observers.interfaces';

/**
 * Base of the Chromium observers that take the same snapshot at the start, on every sample and at the stop of a measurement
 */
export abstract class SnapshotObserver implements ChromiumMetricObserver {
  public abstract readonly name: string;
  public abstract readonly plugins: ChromiumMeasurePlugin[];

  /**
   * @inheritdoc
   */
  public async onStart(accumulator: Metric, developmentTools: CDP.Client): Promise<void> {
    await this.measure(accumulator, developmentTools);
  }

  /**
   * @inheritdoc
   */
  public async onSampling(accumulator: Metric, developmentTools: CDP.Client): Promise<void> {
    await this.measure(accumulator, developmentTools);
  }

  /**
   * @inheritdoc
   */
  public async onStop(accumulator: Metric, developmentTools: CDP.Client): Promise<void> {
    await this.measure(accumulator, developmentTools);
  }

  /**
   * Takes the snapshot and writes it into the accumulator, the same for every hook
   *
   * @param accumulator metrics of the current measurement
   * @param client DevTools connection to the page
   */
  protected abstract measure(accumulator: Metric, client: CDP.Client): Promise<unknown>;
}
