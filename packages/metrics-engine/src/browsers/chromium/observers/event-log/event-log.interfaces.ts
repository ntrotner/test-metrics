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
};
