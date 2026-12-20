import type CDP from 'chrome-remote-interface';
import {
  type Metric,
} from '@test-metrics/core';
import {
  type ChromiumMetricObserver,
} from '../../../../types/observers.interfaces';
import {
  evaluatePageObject,
} from '../../../../helpers/performance/page-evaluation';
import {
  type NavigationTimingObserverOptions,
} from './navigation-timing.interfaces';

const sizeMetrics = ['nextHopProtocol', 'navigationTransferSize', 'navigationEncodedBodySize', 'navigationDecodedBodySize'];
const loadMilestoneMetrics = ['domContentLoadedTime', 'domCompleteTime', 'loadEventTime'];

/**
 * Navigation Timing of every page, read in the page: protocol, transfer sizes and load milestones
 */
export class NavigationTimingObserver implements ChromiumMetricObserver {
  public readonly name = 'navigationTiming';
  public readonly plugins = [];

  private readonly excludedMetrics: Set<string>;

  constructor(protected options?: NavigationTimingObserverOptions) {
    this.excludedMetrics = new Set([
      ...(options?.includeSizes ?? true ? [] : sizeMetrics),
      ...(options?.includeLoadMilestones ?? true ? [] : loadMilestoneMetrics),
    ]);
  }

  /**
   * @inheritdoc
   */
  public async onStart(accumulator: Metric, developmentTools: CDP.Client): Promise<void> {
    await this.common(accumulator, developmentTools);
  }

  /**
   * @inheritdoc
   */
  public async onSampling(accumulator: Metric, developmentTools: CDP.Client): Promise<void> {
    await this.common(accumulator, developmentTools);
  }

  /**
   * @inheritdoc
   */
  public async onStop(accumulator: Metric, developmentTools: CDP.Client): Promise<void> {
    await this.common(accumulator, developmentTools);
  }

  /**
   * Read the navigation timing of the current document and write it into the accumulator
   */
  private async common(accumulator: Metric, client: CDP.Client): Promise<void> {
    const value = await evaluatePageObject(client, this.getNavigationTimingExpression());
    if (value === undefined) {
      return;
    }

    const entries = Object.entries(value).filter(([key]) => !this.excludedMetrics.has(key));
    Object.assign(accumulator, Object.fromEntries(entries));
  }

  /**
   * Reads the navigation entry of the current document. Durations are in milliseconds and relative to the navigation start.
   *
   * Note: Without `Timing-Allow-Origin` cross-origin phases are zeroed by the browser.
   */
  private getNavigationTimingExpression() {
    return `
  (() => {
    const [entry] = performance.getEntriesByType('navigation');
    if (!entry) {
      return null;
    }

    return {
      timeToFirstByte: entry.responseStart - entry.startTime,
      redirectTime: entry.redirectEnd - entry.redirectStart,
      dnsLookupTime: entry.domainLookupEnd - entry.domainLookupStart,
      tcpConnectTime: entry.connectEnd - entry.connectStart,
      tlsTime: entry.secureConnectionStart > 0 ? entry.connectEnd - entry.secureConnectionStart : 0,
      requestTime: entry.responseStart - entry.requestStart,
      responseTime: entry.responseEnd - entry.responseStart,
      domContentLoadedTime: entry.domContentLoadedEventEnd - entry.startTime,
      domCompleteTime: entry.domComplete - entry.startTime,
      loadEventTime: entry.loadEventEnd - entry.startTime,
      nextHopProtocol: entry.nextHopProtocol || '',
      navigationTransferSize: entry.transferSize,
      navigationEncodedBodySize: entry.encodedBodySize,
      navigationDecodedBodySize: entry.decodedBodySize,
    };
  })()
`;
  }
}
