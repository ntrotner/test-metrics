import {
  type CleanRunEntry,
} from '../clean-run-entry';

/**
 * What there is to know about a test that has ended
 */
export type ObservedRun = {
  status: string | undefined;
  expectedStatus: string;
  browserName: string;
  /**
   * Pages of the context, whether they did anything wrong or not
   */
  pages: number;
  /**
   * Requests of the context, whether they did anything wrong or not
   */
  requests: number;
  entries: readonly CleanRunEntry[];
  /**
   * Entries that are accepted
   */
  baseline: readonly CleanRunEntry[];
};

/**
 * How the run of a test is judged
 */
export type CleanRunVerdict =
  | {outcome: 'not-judged'}
  | {outcome: 'unsupported-browser'; browserName: string}
  | {outcome: 'nothing-observed'; pages: number; requests: number}
  | {outcome: 'new-entries'; entries: CleanRunEntry[]}
  | {outcome: 'clean'};
