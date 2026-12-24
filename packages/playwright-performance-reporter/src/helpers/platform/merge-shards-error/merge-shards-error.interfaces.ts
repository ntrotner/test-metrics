/**
 * Reason the output of the shards cannot be merged
 */
export type MergeShardsErrorCode = 'no-input' | 'unsharded-record' | 'total-mismatch' | 'run-mismatch' | 'missing-shard'
  | 'duplicate-shard' | 'invalid-shard' | 'conditions-mismatch' | 'history-overlap';

/**
 * What the error concerns, e.g. the shard directories or the indexes of missing shards
 */
export type MergeShardsErrorDetails = {
  dirs?: string[] | undefined;
  shards?: number[] | undefined;

  /**
   * Every problem the merge found, the error is named after the first that cannot be overridden
   */
  problems?: string[] | undefined;
};
