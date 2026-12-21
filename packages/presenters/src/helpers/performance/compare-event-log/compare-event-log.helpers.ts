import {
  type EventLogSummary,
  type RunSummary,
  type SequenceComparison,
} from '../../../comparison/comparison.interfaces';

/**
 * Most frequent event log of the baseline. A tie goes to the signature seen most recently, as the latest runs are the
 * best guess of the current behaviour; its file is the one of the newest run with that signature.
 *
 * @param eventLogs event logs of the baseline runs, oldest first
 */
function baselineEventLogOf(eventLogs: EventLogSummary[]): EventLogSummary | undefined {
  const counts = new Map<string, number>();
  for (const {signature} of eventLogs) {
    counts.set(signature, (counts.get(signature) ?? 0) + 1);
  }

  let mostFrequent: EventLogSummary | undefined;
  let highestCount = 0;
  for (const eventLog of eventLogs.toReversed()) {
    const count = counts.get(eventLog.signature) ?? 0;
    if (count > highestCount) {
      mostFrequent = eventLog;
      highestCount = count;
    }
  }

  return mostFrequent;
}

/**
 * Compare the event sequence of a test or step in the current run against the baseline.
 * Kept apart from the metric verdicts, as a changed order is informational.
 *
 * @param entityKey stable key of the test or step across runs
 * @param current current run
 * @param baseline runs before the recent runs, oldest first
 * @returns undefined unless both the current run and a baseline run carry a signature
 */
export function compareEventLogs(entityKey: string, current: RunSummary, baseline: RunSummary[]): SequenceComparison | undefined {
  const currentEventLog = current.entities[entityKey]?.eventLog;
  const baselineEventLog = baselineEventLogOf(baseline.flatMap(run => run.entities[entityKey]?.eventLog ?? []));
  if (currentEventLog === undefined || baselineEventLog === undefined) {
    return undefined;
  }

  return {
    status: currentEventLog.signature === baselineEventLog.signature ? 'sequence-unchanged' : 'sequence-changed',
    current: currentEventLog.signature,
    baseline: baselineEventLog.signature,
    ...(currentEventLog.file === undefined ? {} : {currentFile: currentEventLog.file}),
    ...(baselineEventLog.file === undefined ? {} : {baselineFile: baselineEventLog.file}),
  };
}

/**
 * One line for a report on a changed event sequence: its first divergent event, or both signatures when the event log
 * files were not written or could not be read. Not escaped.
 *
 * @param sequence event sequence of a test or step compared against the baseline
 */
export function describeSequenceChange(sequence: SequenceComparison): string {
  return sequence.firstDivergence?.description
    ?? `signature ${sequence.current} differs from the baseline ${sequence.baseline}, the event log files could not be compared`;
}
