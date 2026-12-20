import {
  type ResourceTimingAggregate,
  type ResourceTimingDetail,
} from './resource-timing.interfaces';

/**
 * Entries the resource timing buffer of the page holds unless `bufferSize` is set
 */
export const defaultResourceTimingBufferSize = 500;

/**
 * Aggregates of all resources, all finite numbers
 */
export const aggregateMetrics: Array<keyof ResourceTimingAggregate> = [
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

/**
 * Numbers of a single resource
 */
export const detailNumbers: Array<keyof ResourceTimingDetail> = [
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

/**
 * Strings of a single resource
 */
export const detailStrings: Array<keyof ResourceTimingDetail> = ['name', 'initiatorType', 'nextHopProtocol'];

/**
 * Flags of a single resource
 */
export const detailBooleans: Array<keyof ResourceTimingDetail> = ['cached', 'timingHidden'];
