import {
  type CleanRunEntry,
} from '../clean-run-entry';

/**
 * String that is searched literally, or `RegExp` that is searched anywhere in the text
 */
export type IgnorePattern = string | RegExp;

/**
 * Entries that never count, by what their masked form contains
 */
export type IgnoreRules = {
  /**
   * Matched against the masked URL of `http-error`, `request-failed`, `duplicate-get` and `unexpected-host`, without method and status. The one of an unexpected host is its origin and a slash
   */
  url?: IgnorePattern[];
  /**
   * Matched against the masked text of `console-error`, `page-error` and `console-warning`
   */
  message?: IgnorePattern[];
};

/**
 * Name of a list of patterns
 */
export type IgnoreList = keyof IgnoreRules;

/**
 * Splits the entries of a run into those that count and the number of distinct ones that do not
 */
export type IgnoreEntries = (entries: readonly CleanRunEntry[]) => {kept: CleanRunEntry[]; ignoredCount: number};
