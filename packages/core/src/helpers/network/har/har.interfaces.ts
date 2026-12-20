/**
 * Request as observed via the CDP Network domain
 */
export type NetworkRequestRecord = {
  requestId: string;
  url: string;
  method: string;
  requestHeaders: Record<string, string>;

  /**
   * CDP resource type, e.g. `Document`, `Script`, `Image`, `XHR`
   */
  resourceType: string;

  /**
   * Url of the document that started the request
   */
  documentUrl: string;

  /**
   * Wall time of the start in seconds since epoch
   */
  wallTime: number;

  /**
   * Monotonic time of the start in seconds
   */
  timestamp: number;
  status?: number;
  statusText?: string;
  responseHeaders?: Record<string, string>;
  mimeType?: string;
  protocol?: string;

  /**
   * Timing of a request as reported by the CDP Network domain (`Network.ResourceTiming`), limited to what the HAR needs.
   * Declared here so the helpers stay free of the DevTools types. Offsets are in milliseconds relative to `requestTime`, -1 if not applicable.
   */
  timing?: {
    /**
     * Monotonic time of the start in seconds
     */
    requestTime: number;
    dnsStart: number;
    dnsEnd: number;
    connectStart: number;
    connectEnd: number;
    sslStart: number;
    sslEnd: number;
    sendStart: number;
    sendEnd: number;
    receiveHeadersEnd: number;
  };
  fromCache?: boolean;

  /**
   * Bytes received over the network, including headers
   */
  encodedDataLength?: number;

  /**
   * Monotonic time of the end in seconds
   */
  endTimestamp?: number | undefined;
  errorText?: string;
  redirectURL?: string;
};

/**
 * Timings of an entry in milliseconds, -1 if a phase did not happen
 */
export type HarTimings = {
  blocked: number;
  dns: number;
  connect: number;
  ssl: number;
  send: number;
  wait: number;
  receive: number;
};

/**
 * Entry of a HAR 1.2 log
 */
export type HarEntry = {
  pageref: string;
  startedDateTime: string;
  time: number;
  request: {
    method: string;
    url: string;
    httpVersion: string;
    headers: Array<{name: string; value: string}>;
    queryString: Array<{name: string; value: string}>;
    cookies: Array<{name: string; value: string}>;
    headersSize: -1;
    bodySize: -1;
  };
  response: {
    status: number;
    statusText: string;
    httpVersion: string;
    headers: Array<{name: string; value: string}>;
    cookies: Array<{name: string; value: string}>;
    content: {size: number; mimeType: string};
    redirectURL: string;
    headersSize: -1;
    bodySize: number;
    _error?: string;
  };
  cache: Record<string, never>;
  timings: HarTimings;
  _resourceType: string;
  _transferSize: number;
};

/**
 * HAR 1.2 document
 */
export type Har = {
  log: {
    version: '1.2';
    creator: {name: string; version: string};
    pages: Array<{id: string; title: string; startedDateTime: string; pageTimings: {onContentLoad: -1; onLoad: -1}}>;
    entries: HarEntry[];
  };
};
