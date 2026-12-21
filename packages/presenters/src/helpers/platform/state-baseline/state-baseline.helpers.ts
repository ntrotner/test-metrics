import path from 'node:path';
import fs from 'node:fs';
import {
  Logger,
} from '@test-metrics/core';
import {
  isObject,
} from '../../../comparison/comparison.guards';
import {
  type StateSnapshot,
} from '../../performance/diff-state/diff-state.interfaces';
import {
  stateBaselineIndent,
  stateBaselineVersion,
  updateStateBaselineVariable,
} from './state-baseline.consts';
import {
  isFileSystemError,
  isStateBaseline,
} from './state-baseline.guards';
import {
  type StateBaseline,
  type StateBaselineReadResult,
} from './state-baseline.interfaces';

/**
 * Validate the content of a baseline file. The reasons name the structure only, as the values may hold secrets.
 *
 * @param content text of the baseline file
 */
function parseStateBaseline(content: string): StateBaselineReadResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    // The message of a JSON syntax error quotes the content, so only the fact that it failed is reported
    return {status: 'invalid', reason: 'Not valid JSON'};
  }

  if (isObject(parsed) && parsed['version'] !== stateBaselineVersion) {
    return {status: 'invalid', reason: `Unsupported version, expected ${stateBaselineVersion}`};
  }

  if (!isStateBaseline(parsed)) {
    return {status: 'invalid', reason: 'Not a state baseline of string paths per entry'};
  }

  return {status: 'ok', baseline: parsed};
}

/**
 * Read the committed baseline. Only a file that does not exist is missing; any other failure is invalid and logged
 * with the path and the reason, never with a value of the file.
 *
 * @param filePath committed JSON file, read as UTF-8
 */
export async function readStateBaseline(filePath: string): Promise<StateBaselineReadResult> {
  let result: StateBaselineReadResult;
  try {
    result = parseStateBaseline(await fs.promises.readFile(filePath, 'utf8'));
  } catch (error) {
    if (isFileSystemError(error) && error.code === 'ENOENT') {
      return {status: 'missing'};
    }

    result = {status: 'invalid', reason: `Unreadable file: ${isFileSystemError(error) ? error.code : 'unknown error'}`};
  }

  if (result.status === 'invalid') {
    Logger.error(`Invalid state baseline ${filePath}: ${result.reason}`);
  }

  return result;
}

/**
 * Copy of a record with its keys in code unit order, built by `Object.fromEntries` so a `__proto__` key stays an own key
 *
 * @param record entries or the state of one entry
 */
function sortByKey<Value>(record: Readonly<Record<string, Value>>): Record<string, Value> {
  return Object.fromEntries(Object.entries(record).toSorted(([left], [right]) => (left < right ? -1 : Number(left > right))));
}

/**
 * Write the baseline with sorted keys, so the committed file only changes where the state does
 *
 * @param filePath baseline file, its directory is created when missing
 * @param baseline entries to write
 */
export async function writeStateBaseline(filePath: string, baseline: StateBaseline): Promise<void> {
  const entries: Record<string, StateSnapshot> = Object.fromEntries(Object.entries(baseline.entries).map(([key, snapshot]) => [key, sortByKey(snapshot)]));
  const sorted: StateBaseline = {version: baseline.version, entries: sortByKey(entries)};
  await fs.promises.mkdir(path.dirname(filePath), {recursive: true});
  await fs.promises.writeFile(filePath, `${JSON.stringify(sorted, undefined, stateBaselineIndent)}\n`, 'utf8');
}

/**
 * Whether the baseline is rewritten instead of compared: by the option or by `UPDATE_STATE_BASELINE=1`
 *
 * @param option `update` option of the presenter
 * @param environment environment variables of the process
 */
export function isUpdateRequested(option: boolean | undefined, environment: Readonly<Record<string, string | undefined>>): boolean {
  return option === true || environment[updateStateBaselineVariable] === '1';
}
