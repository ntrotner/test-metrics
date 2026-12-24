import fs from 'node:fs';
import path from 'node:path';
import {
  type EventLogEntry,
  isEventLogEntryList,
  Logger,
} from '@test-metrics/core';
import {
  type SignatureComparison,
} from '../../../comparison/comparison.interfaces';
import {
  diffSequences,
  findFirstDivergence,
} from '../../performance/signature-diff';

/**
 * Read an event log file for the first-divergence report. A missing or broken file only costs that detail, so it is
 * logged and gives undefined instead of failing the comparison.
 *
 * @param filePath json file written by the eventLog observer
 */
export async function readEventLog(filePath: string): Promise<EventLogEntry[] | undefined> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(await fs.promises.readFile(filePath, 'utf8'));
  } catch (error) {
    Logger.warning(`Event log ${filePath} could not be read: ${String(error)}`);
    return undefined;
  }

  if (!isEventLogEntryList(parsed)) {
    Logger.warning(`Event log ${filePath} is not a list of {kind, text} entries`);
    return undefined;
  }

  return parsed;
}

/**
 * Entries of an event log file as `<kind> "<text>"`, undefined if it could not be read
 *
 * @param filePath as the observer wrote it, relative to the working directory
 */
async function readEventLabels(filePath: string): Promise<string[] | undefined> {
  const entries = await readEventLog(path.resolve(filePath));
  return entries?.map(({kind, text}) => `${kind} ${JSON.stringify(text)}`);
}

/**
 * Replaces the bare verdict of a changed event log with the difference between the entries of its files, including the
 * first divergent one. Unchanged if a file is missing or unreadable, or if the files hold the same entries.
 *
 * @param comparison verdict of a signature metric; one without both files is returned as is
 */
export async function withEventLogDiff(comparison: SignatureComparison): Promise<SignatureComparison> {
  if (comparison.baselineFile === undefined || comparison.recentFile === undefined) {
    return comparison;
  }

  const [baseline, recent] = await Promise.all([readEventLabels(comparison.baselineFile), readEventLabels(comparison.recentFile)]);
  const firstDivergence = baseline && recent ? findFirstDivergence(baseline, recent) : undefined;
  return baseline && recent && firstDivergence ? {...comparison, ...diffSequences(baseline, recent), firstDivergence} : comparison;
}
