import {
  type EventLogKind,
} from './event-log.interfaces';

/**
 * Every kind of event the log records, in the order of the docs
 */
export const eventLogKinds: readonly EventLogKind[] = ['console', 'error', 'navigation', 'request'];

/**
 * Longest text of an entry in UTF-16 code units, the truncation marker included
 */
export const maxEventTextLength = 200;

/**
 * Appended to a truncated text, counted inside `maxEventTextLength`
 */
export const truncationMarker = '...';

/**
 * Separates the console type from its arguments, and the kind from the text in the signature
 */
export const eventKindSeparator = ':';

/**
 * Joins the console arguments, and the method and URL of a request
 */
export const eventFieldSeparator = ' ';

/**
 * Joins the entries of the sequence that is hashed into the signature
 */
export const eventSignatureSeparator = '\n';
