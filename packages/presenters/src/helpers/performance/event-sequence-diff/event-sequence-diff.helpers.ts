import {
  type EventLogEntry,
} from '@test-metrics/core';
import {
  type SequenceDiff,
} from './event-sequence-diff.interfaces';
import {
  endOfLogLabel,
} from './event-sequence-diff.consts';

/**
 * Whether two optional entries hold the same kind and text
 *
 * @param baseline entry of the baseline, undefined past its end
 * @param current entry of the current run, undefined past its end
 */
function isSameEntry(baseline: EventLogEntry | undefined, current: EventLogEntry | undefined): boolean {
  return baseline?.kind === current?.kind && baseline?.text === current?.text;
}

/**
 * Compare two event logs entry by entry, as order matters; undefined when they are equal
 *
 * @param baseline entries of the baseline run
 * @param current entries of the current run
 */
export function diffEventSequences(baseline: readonly EventLogEntry[], current: readonly EventLogEntry[]): SequenceDiff | undefined {
  const length = Math.max(baseline.length, current.length);
  for (let index = 0; index < length; index++) {
    const baselineEntry = baseline[index];
    const currentEntry = current[index];
    if (!isSameEntry(baselineEntry, currentEntry)) {
      return {
        index,
        ...(baselineEntry === undefined ? {} : {baseline: baselineEntry}),
        ...(currentEntry === undefined ? {} : {current: currentEntry}),
        baselineLength: baseline.length,
        currentLength: current.length,
      };
    }
  }

  return undefined;
}

/**
 * One side of a divergence as `<kind> "<text>"`, or the end of the log
 *
 * @param entry entry of one run, undefined past its end
 */
function describeEntry(entry: EventLogEntry | undefined): string {
  return entry === undefined ? endOfLogLabel : `${entry.kind} ${JSON.stringify(entry.text)}`;
}

/**
 * One line for a report, numbering the event from 1. The text is not escaped, the report escapes it for its format.
 *
 * @param diff divergence from `diffEventSequences`
 */
export function describeSequenceDiff(diff: SequenceDiff): string {
  return `Event ${diff.index + 1} differs: baseline ${describeEntry(diff.baseline)}, current ${describeEntry(diff.current)}`;
}
