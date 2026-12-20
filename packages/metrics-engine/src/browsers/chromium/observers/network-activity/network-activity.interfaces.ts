import type CDP from 'chrome-remote-interface';
import {
  type ObserverOptions,
} from '@test-metrics/core';

/**
 * Options for the NetworkActivityObserver
 */
export type NetworkActivityObserverOptions = Partial<ObserverOptions> & {
  /**
   * When true, sampling returns full details array. When false (default), only aggregated values.
   */
  includeDetailsInSampling?: boolean;

  /**
   * Write the requests of a target between start and stop as HAR 1.2 file, e.g. one per step
   */
  har?: NetworkHarOptions;

  /**
   * Glob patterns (`*` and `?`) of hosts that are first party, e.g. `['example.com', '*.example.com']`.
   * Defaults to requests to the same site as the document that started them.
   */
  firstPartyHosts?: string[];
};

/**
 * Options of the HAR export
 */
export type NetworkHarOptions = {
  /**
   * Folder for the HAR files. Created if missing.
   */
  outputDir: string;

  /**
   * Prefix of the HAR file names. Defaults to `network`.
   */
  filePrefix?: string;

  /**
   * Only include requests whose url matches, a glob pattern (`*` and `?`) or a regular expression
   */
  urlFilter?: string | RegExp;
};

/**
 * Network activity data for a single request
 */
export type NetworkActivity = {
  requestId: string;
  url: string;
  method: string;
  status?: number;
  transferSize?: number;
  duration?: number;
  timestamp: number;
};

/**
 * Totals of the requests of a target since the start of `networkActivity`
 */
export type NetworkAggregatedMetrics = {
  totalNetworkRequests: number;
  totalNetworkTransferSize: number;
  totalNetworkDuration: number;
};

/**
 * Network activity observer result
 */
export type NetworkActivityResult = NetworkAggregatedMetrics & NetworkBreakdownMetrics & {
  networkActivities: NetworkActivity[];

  /**
   * Path of the HAR file, with the `har` option
   */
  harFile?: string;
};

/**
 * Requests and transfer size of third parties and per resource type, e.g. `totalNetworkScriptTransferSize`.
 * Resource types are only reported once a request of the type was seen.
 */
export type NetworkBreakdownMetrics = {
  totalNetworkThirdPartyRequests: number;
  totalNetworkThirdPartyTransferSize: number;
} & Record<`totalNetwork${string}Requests` | `totalNetwork${string}TransferSize`, number>;

/**
 * Typical return value for a cdp client listener
 */
export type CdpClientSubscription = () => CDP.Client;
