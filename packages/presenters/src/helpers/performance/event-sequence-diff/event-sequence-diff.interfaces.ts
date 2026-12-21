import {
  type EventLogEntry,
} from '@test-metrics/core';

/**
 * First point where the event log of the current run leaves the baseline; a side that has already ended has no entry
 */
export type SequenceDiff = {
  index: number;
  baseline?: EventLogEntry;
  current?: EventLogEntry;
  baselineLength: number;
  currentLength: number;
};
