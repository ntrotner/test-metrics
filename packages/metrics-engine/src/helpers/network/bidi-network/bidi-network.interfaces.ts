import type Protocol from 'devtools-protocol/types/protocol';

/**
 * Header of a BiDi request or response, whose value is a string or base64 encoded bytes
 */
export type BidiHeader = {
  name: string;
  value: {
    type: 'string' | 'base64';
    value: string;
  };
};

/**
 * Phases of a BiDi request (`network.FetchTimingInfo`), milliseconds relative to `timeOrigin`, 0 if a phase did not happen
 */
export type BidiFetchTimingInfo = {
  fetchStart: number;
  dnsStart: number;
  dnsEnd: number;
  connectStart: number;
  connectEnd: number;
  tlsStart: number;
  requestStart: number;
  responseStart: number;
  responseEnd: number;
};

/**
 * Request of a BiDi network event (`network.RequestData`)
 */
export type BidiRequestData = {
  request: string;
  url: string;
  method: string;
  headers: BidiHeader[];
  destination: string;
  // eslint-disable-next-line @typescript-eslint/no-restricted-types -- BiDi sends null for a request without initiator
  initiatorType: string | null;
  timings: BidiFetchTimingInfo;
};

/**
 * Response of a BiDi network event (`network.ResponseData`)
 */
export type BidiResponseData = {
  url: string;
  protocol: string;
  status: number;
  statusText: string;
  fromCache: boolean;
  headers: BidiHeader[];
  mimeType: string;
  bytesReceived: number;
};

/**
 * Parameters every BiDi network event shares (`network.BaseParameters`), `timestamp` in milliseconds since epoch
 */
export type BidiNetworkParameters = {
  // eslint-disable-next-line @typescript-eslint/no-restricted-types -- BiDi sends null for a request of no browsing context, e.g. of a worker
  context: string | null;
  redirectCount: number;
  request: BidiRequestData;
  timestamp: number;
};

/**
 * Parameters of `network.responseStarted` and `network.responseCompleted`
 */
export type BidiResponseParameters = BidiNetworkParameters & {
  response: BidiResponseData;
};

/**
 * Parameters of `network.fetchError`
 */
export type BidiFetchErrorParameters = BidiNetworkParameters & {
  errorText: string;
};

/**
 * Network event of CDP that a BiDi network event translates to, as the `networkActivity` observer listens for it
 */
type CdpNetworkEvent =
  | {method: 'Network.requestWillBeSent'; parameters: Protocol.Network.RequestWillBeSentEvent}
  | {method: 'Network.responseReceived'; parameters: Protocol.Network.ResponseReceivedEvent}
  | {method: 'Network.loadingFinished'; parameters: Protocol.Network.LoadingFinishedEvent}
  | {method: 'Network.loadingFailed'; parameters: Protocol.Network.LoadingFailedEvent};

/**
 * What the translation of one BiDi event needs from the events before it. Replaced, never changed, by each translation.
 */
export type BidiNetworkState = {
  /**
   * Redirect response per request id, which the next request of the id carries as `redirectResponse`
   */
  redirects: ReadonlyMap<string, Protocol.Network.Response>;

  /**
   * Url of the latest document per browsing context, the `documentURL` of its requests
   */
  documents: ReadonlyMap<string, string>;
};

/**
 * Result of translating one BiDi network event
 */
export type BidiNetworkTranslation = {
  /**
   * CDP event to emit, undefined if the BiDi event has none, e.g. the response of a redirect or a malformed payload
   */
  event?: CdpNetworkEvent | undefined;
  state: BidiNetworkState;
};
