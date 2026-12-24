import {
  type MergeShardsErrorCode,
  type MergeShardsErrorDetails,
} from './merge-shards-error.interfaces';

/**
 * The shard directories cannot be merged, e.g. as a shard is missing or measured twice. Nothing was written.
 * The message names the directory or shard and how to fix it, the code tells the reasons apart.
 */
export class MergeShardsError extends Error {
  public override readonly name = 'MergeShardsError';

  /**
   * @param code reason the shards cannot be merged
   * @param message what is wrong and how to fix it
   * @param details directories, shards and problems the error concerns
   */
  constructor(public readonly code: MergeShardsErrorCode, message: string, public readonly details: MergeShardsErrorDetails = {}) {
    super(message);
  }
}
