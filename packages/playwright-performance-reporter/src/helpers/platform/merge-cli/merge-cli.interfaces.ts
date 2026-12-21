import {
  type MergeShardsOptions,
} from '../merge-shards';

/**
 * What the arguments of the command line ask for: a merge, the usage, or nothing valid
 */
export type MergeCommand = {
  kind: 'merge';
  options: MergeShardsOptions;

  /**
   * Print the result or the error as JSON on stdout instead of a sentence
   */
  json: boolean;
} | {
  kind: 'help';
} | {
  kind: 'usage-error';

  /**
   * What is wrong with the arguments, printed before the usage
   */
  message: string;
};
