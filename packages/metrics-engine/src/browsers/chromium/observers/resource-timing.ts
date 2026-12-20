import type CDP from 'chrome-remote-interface';
import {
  type Metric,
  pickMetrics,
} from '@test-metrics/core';
import {
  type ChromiumMetricObserver,
} from '../../../types/observers.interfaces';

/**
 * Options for the ResourceTimingObserver
 */
type ResourceTimingObserverOptions = {
  /**
   * When true (default), the per-resource details are written to `resourceTimings`.
   */
  includeDetails?: boolean;

  /**
   * Size of the resource timing buffer of the page, to avoid dropping entries. Defaults to 500.
   */
  bufferSize?: number;
};

/**
 * Timing breakdown of a single resource in milliseconds
 */
type ResourceTimingDetail = {
  name: string;
  initiatorType: string;
  nextHopProtocol: string;
  transferSize: number;
  encodedBodySize: number;
  decodedBodySize: number;
  dnsTime: number;
  tcpTime: number;
  tlsTime: number;
  requestTime: number;
  responseTime: number;
  redirectTime: number;
  blockedTime: number;
  cached: boolean;
  timingHidden: boolean;
};

/**
 * Aggregated resource timing metrics
 */
type ResourceTimingAggregate = {
  totalResources: number;
  totalTransferSize: number;
  totalEncodedBodySize: number;
  totalDecodedBodySize: number;
  totalDnsTime: number;
  totalTcpTime: number;
  totalTlsTime: number;
  totalRequestTime: number;
  totalResponseTime: number;
  totalRedirectTime: number;
  totalBlockedTime: number;
  cacheHits: number;
  timingHiddenResources: number;
};

const aggregateMetrics: Array<keyof ResourceTimingAggregate> = [
  'totalResources',
  'totalTransferSize',
  'totalEncodedBodySize',
  'totalDecodedBodySize',
  'totalDnsTime',
  'totalTcpTime',
  'totalTlsTime',
  'totalRequestTime',
  'totalResponseTime',
  'totalRedirectTime',
  'totalBlockedTime',
  'cacheHits',
  'timingHiddenResources',
];
const detailNumbers: Array<keyof ResourceTimingDetail> = [
  'transferSize',
  'encodedBodySize',
  'decodedBodySize',
  'dnsTime',
  'tcpTime',
  'tlsTime',
  'requestTime',
  'responseTime',
  'redirectTime',
  'blockedTime',
];
const detailStrings: Array<keyof ResourceTimingDetail> = ['name', 'initiatorType', 'nextHopProtocol'];
const detailBooleans: Array<keyof ResourceTimingDetail> = ['cached', 'timingHidden'];

export class ResourceTimingObserver implements ChromiumMetricObserver {
  public readonly name = 'resourceTiming';
  public readonly plugins = [];

  /**
   * Only sends `Runtime.evaluate`, so it also runs in browsers without the Chrome DevTools Protocol
   */
  public readonly capabilities = ['evaluate'] as const;

  private readonly includeDetails: boolean;
  private readonly bufferSize: number;

  constructor(protected options?: ResourceTimingObserverOptions) {
    this.includeDetails = options?.includeDetails ?? true;
    const bufferSize = options?.bufferSize;
    this.bufferSize = typeof bufferSize === 'number' && Number.isFinite(bufferSize) && bufferSize > 0 ? Math.floor(bufferSize) : 500;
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
   * Evaluate the resource timings in the page and write them into the accumulator
   */
  private async common(accumulator: Metric, client: CDP.Client) {
    return new Promise(resolve => {
      client.send('Runtime.evaluate', {expression: this.getResourceTimingExpression(), returnByValue: true}, (error, cdpResponse) => {
        const result = cdpResponse && 'result' in cdpResponse ? cdpResponse.result : undefined;
        const value: unknown = result?.value;
        if (error || result?.type !== 'object' || typeof value !== 'object' || value === null) {
          resolve(false);
          return;
        }

        const resourceTimings: unknown = Reflect.get(value, 'resourceTimings');
        Object.assign(
          accumulator,
          pickMetrics(value, aggregateMetrics),
          this.includeDetails && Array.isArray(resourceTimings) ? {resourceTimings: resourceTimings.map(detail => this.pickDetail(detail))} : {},
        );
        resolve(true);
      });
    });
  }

  /**
   * Copies the known keys of a resource read from the page, as the page controls the value
   */
  private pickDetail(detail: unknown): Record<string, string | number | boolean> {
    const flags = detailBooleans.flatMap((key): Array<[string, boolean]> => {
      const flag: unknown = typeof detail === 'object' && detail !== null && Object.hasOwn(detail, key) ? Reflect.get(detail, key) : undefined;
      return typeof flag === 'boolean' ? [[key, flag]] : [];
    });

    return {...pickMetrics(detail, detailNumbers, detailStrings), ...Object.fromEntries(flags)};
  }

  /**
   * Reads all resource entries of the page and breaks them down into their phases.
   *
   * Note: a phase is 0 if its start is unavailable, e.g. for cross-origin resources without `Timing-Allow-Origin`.
   */
  private getResourceTimingExpression() {
    return `
  (() => {
    try {
      performance.setResourceTimingBufferSize(${this.bufferSize});
    } catch {}

    const phase = (start, end) => start > 0 ? end - start : 0;
    const resourceTimings = performance.getEntriesByType('resource').map(entry => ({
      name: entry.name,
      initiatorType: entry.initiatorType,
      nextHopProtocol: entry.nextHopProtocol || '',
      transferSize: entry.transferSize,
      encodedBodySize: entry.encodedBodySize,
      decodedBodySize: entry.decodedBodySize,
      dnsTime: phase(entry.domainLookupStart, entry.domainLookupEnd),
      tcpTime: phase(entry.connectStart, entry.connectEnd),
      tlsTime: phase(entry.secureConnectionStart, entry.connectEnd),
      requestTime: phase(entry.requestStart, entry.responseStart),
      responseTime: phase(entry.responseStart, entry.responseEnd),
      redirectTime: phase(entry.redirectStart, entry.redirectEnd),
      blockedTime: entry.fetchStart - entry.startTime,
      cached: entry.transferSize === 0 && entry.decodedBodySize > 0,
      timingHidden: entry.responseStart === 0,
    }));

    const sum = key => resourceTimings.reduce((total, resource) => total + (resource[key] || 0), 0);
    const count = key => resourceTimings.filter(resource => resource[key]).length;

    return {
      totalResources: resourceTimings.length,
      totalTransferSize: sum('transferSize'),
      totalEncodedBodySize: sum('encodedBodySize'),
      totalDecodedBodySize: sum('decodedBodySize'),
      totalDnsTime: sum('dnsTime'),
      totalTcpTime: sum('tcpTime'),
      totalTlsTime: sum('tlsTime'),
      totalRequestTime: sum('requestTime'),
      totalResponseTime: sum('responseTime'),
      totalRedirectTime: sum('redirectTime'),
      totalBlockedTime: sum('blockedTime'),
      cacheHits: count('cached'),
      timingHiddenResources: count('timingHidden'),
      resourceTimings,
    };
  })()
`;
  }
}
