import {
  type RecordedStoreAction,
  type StoreActionsSummaryOptions,
} from '../../../../helpers/performance/store-actions-summary';

/**
 * Options for the StoreActionsObserver: `ignoreTypes` (globs, default none), `payload` (`hash` or `none`,
 * default `hash`), `maxActions` (default 200) and `maxTypes` (default 50)
 */
export type StoreActionsObserverOptions = StoreActionsSummaryOptions;

/**
 * The page buffer of the store actions shim, as read by the observer
 */
export type StoreActionsSnapshot = {
  actions: RecordedStoreAction[];
  /**
   * Actions beyond the buffer bound, only counted
   */
  overflow: number;
  /**
   * Payloads cut at the size bound
   */
  truncated: number;
  /**
   * Actions with a payload that could not be read
   */
  failed: number;
  /**
   * Whether another DevTools extension was present, so the shim records nothing
   */
  foreign: boolean;
};
