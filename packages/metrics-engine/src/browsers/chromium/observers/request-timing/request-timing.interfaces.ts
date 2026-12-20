/**
 * Endpoint with its own duration metric
 */
type RequestTimingEndpoint = {
  /**
   * Name in the metric `requestDuration:<name>`
   */
  name: string;

  /**
   * Glob pattern (`*` and `?`) of the url
   */
  pattern: string;
};

/**
 * Options for the RequestTimingObserver
 */
export type RequestTimingObserverOptions = {
  /**
   * Endpoints with their own 95th percentile of the duration, e.g. `{name: 'search', pattern: '*\/api/search*'}`
   */
  endpoints: RequestTimingEndpoint[];

  /**
   * Amount of requests in `slowestRequests`. Defaults to 5.
   */
  topSlowest: number;
};
