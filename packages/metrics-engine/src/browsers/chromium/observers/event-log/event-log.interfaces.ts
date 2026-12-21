import {
  type EventLogEntry,
  type EventLogKind,
  type EventLogRule,
  type ObserverOptions,
} from '@test-metrics/core';

/**
 * Options for the EventLogObserver
 */
export type EventLogObserverOptions = Partial<ObserverOptions> & {
  /**
   * Kinds of events to record, only their listeners are registered. Defaults to all four.
   */
  kinds?: readonly EventLogKind[] | undefined;

  /**
   * Only record requests and navigations whose url matches, a glob pattern (`*` and `?`) or a regular expression
   */
  urlFilter?: string | RegExp | undefined;

  /**
   * Replacements applied in order to the text of every entry before it is truncated, e.g. to remove volatile ids
   */
  normalize?: readonly EventLogRule[] | undefined;

  /**
   * Entries kept per window, the first ones win. Counters keep counting beyond it. Defaults to 1000.
   */
  maxEvents?: number | undefined;

  /**
   * Folder for a JSON file of the entries of every stopped window with entries. Created if missing.
   * Without it no file is written, as console and error text can hold secrets.
   */
  outputDir?: string | undefined;

  /**
   * Prefix of the file names. Defaults to `eventLog`.
   */
  filePrefix?: string | undefined;
};

/**
 * Totals of a window, not limited by the number of kept entries
 */
type EventLogCounters = {
  totalEventLogEvents: number;

  /**
   * Console messages of type `error`
   */
  totalConsoleErrors: number;

  /**
   * Uncaught exceptions
   */
  totalPageErrors: number;

  /**
   * Navigations of the main frame
   */
  totalNavigations: number;
};

/**
 * Events of a client since its latest start
 */
export type EventLogWindow = {
  entries: EventLogEntry[];
  counters: EventLogCounters;

  /**
   * Whether the overflow of `maxEvents` was logged
   */
  overflowWarned: boolean;
};
