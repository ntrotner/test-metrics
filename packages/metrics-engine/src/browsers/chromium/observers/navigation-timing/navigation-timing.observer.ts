import type CDP from 'chrome-remote-interface';
import {
  type Metric,
  pickMetrics,
} from '@test-metrics/core';
import {
  type ChromiumMetricObserver,
} from '../../../../types/observers.interfaces';
import {
  SnapshotObserver,
} from '../../../../helpers/performance/snapshot-observer';
import {
  evaluatePageObject,
} from '../../../../helpers/performance/page-evaluation';
import {
  type NavigationTimingObserverOptions,
} from './navigation-timing.interfaces';

const sizeMetrics = ['nextHopProtocol', 'navigationTransferSize', 'navigationEncodedBodySize', 'navigationDecodedBodySize'];
const timingMetrics = [
  'timeToFirstByte',
  'redirectTime',
  'dnsLookupTime',
  'tcpConnectTime',
  'tlsTime',
  'requestTime',
  'responseTime',
  'domContentLoadedTime',
  'domCompleteTime',
  'loadEventTime',
  'navigationTransferSize',
  'navigationEncodedBodySize',
  'navigationDecodedBodySize',
];
const loadMilestoneMetrics = ['domContentLoadedTime', 'domCompleteTime', 'loadEventTime'];

/**
 * Navigation Timing of every page, read in the page: protocol, transfer sizes and load milestones
 */
export class NavigationTimingObserver extends SnapshotObserver implements ChromiumMetricObserver {
  public readonly name = 'navigationTiming';
  public readonly plugins = [];

  /**
   * Only sends `Runtime.evaluate`, so it also runs in browsers without the Chrome DevTools Protocol
   */
  public readonly capabilities = ['evaluate'] as const;

  private readonly numberMetrics: string[];
  private readonly stringMetrics: string[];

  constructor(protected options?: NavigationTimingObserverOptions) {
    super();
    const excludedMetrics = new Set([
      ...(options?.includeSizes ?? true ? [] : sizeMetrics),
      ...(options?.includeLoadMilestones ?? true ? [] : loadMilestoneMetrics),
    ]);
    this.numberMetrics = timingMetrics.filter(metric => !excludedMetrics.has(metric));
    this.stringMetrics = ['nextHopProtocol'].filter(metric => !excludedMetrics.has(metric));
  }

  /**
   * @inheritdoc
   */
  protected async measure(accumulator: Metric, client: CDP.Client): Promise<void> {
    const value = await evaluatePageObject(client, this.getNavigationTimingExpression());
    if (value === undefined) {
      return;
    }

    Object.assign(accumulator, pickMetrics(value, this.numberMetrics, this.stringMetrics));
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
