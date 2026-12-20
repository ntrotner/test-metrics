import {
  type SupportedBrowsers,
  type TargetMetric,
} from '@test-metrics/core';
import {
  type WebkitMetricObserver,
} from '../../types/observers.interfaces';
import {
  type BrowserClient,
} from '../browser.interfaces';

export class WebkitClient implements BrowserClient {
  /**
   * @inheritdoc
   */
  public async connect(): Promise<void> {}

  /**
   * @inheritdoc
   */
  public async getMetric(_metric: WebkitMetricObserver): Promise<TargetMetric[]> {
    return [];
  }

  /**
   * @inheritdoc
   */
  public destroy() {
    return null;
  }

  /**
   * @inheritdoc
   */
  public getBrowserName(): SupportedBrowsers {
    return 'webkit';
  }
}
