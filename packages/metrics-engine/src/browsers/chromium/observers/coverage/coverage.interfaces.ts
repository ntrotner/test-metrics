import {
  type ObserverOptions,
} from '@test-metrics/core';

/**
 * Options for the CoverageObserver
 */
export type CoverageObserverOptions = ObserverOptions & {

  /**
   * Report the used and unused characters of the scripts
   */
  js: boolean;

  /**
   * Report the used and unused characters of the page's stylesheets
   */
  css: boolean;

  /**
   * Collect block coverage instead of function coverage, more precise but slower
   */
  detailed: boolean;
};

