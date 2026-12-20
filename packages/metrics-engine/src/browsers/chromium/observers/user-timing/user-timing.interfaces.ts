/**
 * Entry types of the User Timing and Element Timing APIs
 */
type UserTimingEntryType = 'mark' | 'measure' | 'element';

/**
 * Options for the UserTimingObserver
 */
export type UserTimingObserverOptions = {
  /**
   * Glob pattern (`*` and `?`) of the entry names, for elements the `elementtiming` identifier. Defaults to `'*'`.
   */
  namePattern: string;

  /**
   * Entry types to collect. Defaults to all.
   */
  entryTypes: UserTimingEntryType[];

  /**
   * Prefix of the output keys. Defaults to `userTiming`.
   */
  prefix: string;

  /**
   * Maximum amount of names per type, to bound the output with dynamic names. Defaults to 50.
   */
  maxNames: number;
};
