import fs from 'node:fs';
import {
  type EventLogEntry,
  isEventLogEntryList,
  Logger,
} from '@test-metrics/core';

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
