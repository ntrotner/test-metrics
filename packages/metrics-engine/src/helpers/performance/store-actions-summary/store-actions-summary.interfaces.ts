import {
  type Metric,
} from '@test-metrics/core';

/**
 * An action the page recorded from `send(action, state)`, its payload normalised to a string with sorted keys
 */
export type RecordedStoreAction = {
  type: string;
  payload?: string | undefined;
};

/**
 * How the recorded actions of a test or step become metrics
 */
export type StoreActionsSummaryOptions = {
  /**
   * Globs of action types to leave out, matched against the type as the page sent it
   */
  ignoreTypes: readonly string[];
  /**
   * `hash` adds an md5 digest over the types and payloads in order, `none` omits it
   */
  payload: 'hash' | 'none';
  /**
   * Most action types kept in the sequence and the digest
   */
  maxActions: number;
  /**
   * Most distinct action types counted on their own
   */
  maxTypes: number;
};

/**
 * The per-type counts as metrics, and the actions left out by the bounds
 */
export type StoreActionTypeCounts = {
  counts: Metric;
  dropped: number;
};
