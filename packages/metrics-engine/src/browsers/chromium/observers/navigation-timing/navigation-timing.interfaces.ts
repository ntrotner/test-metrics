/**
 * Options for the NavigationTimingObserver
 */
export type NavigationTimingObserverOptions = {
  /**
   * When true (default), include the transfer, encoded and decoded body size and the nextHopProtocol of the document.
   */
  includeSizes?: boolean;

  /**
   * When true (default), include the domContentLoaded, domComplete and loadEvent milestones.
   */
  includeLoadMilestones?: boolean;
};
