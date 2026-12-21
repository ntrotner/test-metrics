import {
  eventLogKinds,
} from './event-log.consts';
import {
  type EventLogEntry,
  type EventLogKind,
} from './event-log.interfaces';

/**
 * Whether a value is one of `eventLogKinds`
 *
 * @param value e.g. the `kind` of a parsed entry
 */
export function isEventLogKind(value: unknown): value is EventLogKind {
  const kinds: readonly string[] = eventLogKinds;
  return typeof value === 'string' && kinds.includes(value);
}

/**
 * Whether parsed json is an entry with a known kind and a string text
 *
 * @param value parsed json
 */
export function isEventLogEntry(value: unknown): value is EventLogEntry {
  return typeof value === 'object' && value !== null
    && 'kind' in value && isEventLogKind(value.kind)
    && 'text' in value && typeof value.text === 'string';
}

/**
 * Whether parsed json is the list of entries of an event log file
 *
 * @param value parsed json
 */
export function isEventLogEntryList(value: unknown): value is EventLogEntry[] {
  return Array.isArray(value) && value.every(entry => isEventLogEntry(entry));
}
