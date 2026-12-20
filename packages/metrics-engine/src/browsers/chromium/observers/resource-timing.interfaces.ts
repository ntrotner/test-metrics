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
