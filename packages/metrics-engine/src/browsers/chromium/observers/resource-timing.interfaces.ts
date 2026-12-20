/**
 * Options for the ResourceTimingObserver
 */
export type ResourceTimingObserverOptions = {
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

/**
 * Resource timing observer result
 */
export type ResourceTimingResult = ResourceTimingAggregate & {
  resourceTimings: ResourceTimingDetail[];
};
