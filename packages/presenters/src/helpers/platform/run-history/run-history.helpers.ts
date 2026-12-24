import {
  Buffer,
} from 'node:buffer';
import path from 'node:path';
import fs from 'node:fs';
import {
  type ResultAccumulator,
  isResultAccumulator,
} from '@test-metrics/core';
import {
  runRecordVersion,
} from '../../../comparison/comparison.consts';
import {
  type ExcludedRun,
  type RunSummary,
} from '../../../comparison/comparison.interfaces';
import {
  isRunRecord,
} from '../../../comparison/comparison.guards';
import {
  isObject,
} from '../plain-object';
import {
  summarizeRun,
} from '../../performance/summarize-run';
import {
  groupShards,
  type ShardGroups,
} from '../../performance/merge-runs';
import {
  type LoadedRun,
} from './run-history.interfaces';
import {
  recordProbeBytes,
} from './run-history.consts';

/**
 * Read the json chunks of the current run and condense them
 *
 * @param filePath json chunk file of the staged run
 * @param file name of the compact record of the run in the history
 * @param bandPercentile percentile of the lower band
 */
export async function readStagedRun(filePath: string, file: string, bandPercentile: number): Promise<LoadedRun> {
  let chunks: unknown;
  try {
    chunks = JSON.parse(await fs.promises.readFile(filePath, 'utf8'));
  } catch (error) {
    return {excluded: {file, reason: `Unreadable json: ${String(error)}`}};
  }

  const list: unknown[] = Array.isArray(chunks) ? chunks : [];
  const results = list.filter((chunk): chunk is ResultAccumulator => isResultAccumulator(chunk));
  if (!Array.isArray(chunks) || results.length !== list.length) {
    return {excluded: {file, reason: 'Not a list of json chunks'}};
  }

  const {mtimeMs} = await fs.promises.stat(filePath);
  return {run: summarizeRun(results, {file, bandPercentile, fallbackStartedAt: mtimeMs})};
}

/**
 * Whether a file starts like a json object, without reading a large legacy file of json chunks completely
 *
 * @param filePath file in the history
 */
async function startsWithObject(filePath: string): Promise<boolean> {
  const file = await fs.promises.open(filePath, 'r');
  try {
    const {buffer, bytesRead} = await file.read({buffer: Buffer.alloc(recordProbeBytes), position: 0});
    return buffer.subarray(0, bytesRead).toString('utf8').trimStart().startsWith('{');
  } finally {
    await file.close();
  }
}

/**
 * Read a compact record of the history. Legacy json chunks and other versions are excluded, but never changed.
 *
 * @param filePath compact record of a run
 */
async function loadRunRecord(filePath: string): Promise<LoadedRun> {
  const file = path.basename(filePath);
  let record: unknown;
  try {
    if (!await startsWithObject(filePath)) {
      return {excluded: {file, reason: 'Not a compact run record, e.g. raw history of an earlier version'}};
    }

    record = JSON.parse(await fs.promises.readFile(filePath, 'utf8'));
  } catch (error) {
    return {excluded: {file, reason: `Unreadable json: ${String(error)}`}};
  }

  if (isObject(record) && typeof record['version'] === 'number' && record['version'] !== runRecordVersion) {
    return {excluded: {file, reason: `Unsupported run record version ${record['version']}`}};
  }

  if (!isRunRecord(record)) {
    return {excluded: {file, reason: 'Not a compact run record, e.g. raw history of an earlier version'}};
  }

  const {version, ...run} = record;
  return {run};
}

/**
 * Read all compact records of the history directory, oldest first. The shard records of one CI run become one run,
 * and the shard records that cannot be merged are excluded with the files that could not be read.
 *
 * @param historyDir directory with the compact records
 * @param ignoredPaths files that are not part of the history
 */
export async function loadHistory(historyDir: string, ignoredPaths: string[]): Promise<ShardGroups> {
  const runs: RunSummary[] = [];
  const excluded: ExcludedRun[] = [];
  const ignored = new Set(ignoredPaths.map(filePath => path.resolve(filePath)));

  let files: string[];
  try {
    files = await fs.promises.readdir(historyDir);
  } catch {
    return {runs, excluded, members: new Map()};
  }

  for (const file of files.toSorted()) {
    if (!file.endsWith('.json') || ignored.has(path.resolve(historyDir, file))) {
      continue;
    }

    // eslint-disable-next-line no-await-in-loop -- sequential read keeps memory usage low for large histories
    const loaded = await loadRunRecord(path.join(historyDir, file));
    if ('run' in loaded) {
      runs.push(loaded.run);
    } else {
      excluded.push(loaded.excluded);
    }
  }

  const grouped = groupShards(runs);
  return {...grouped, excluded: [...excluded, ...grouped.excluded].toSorted((a, b) => a.file.localeCompare(b.file))};
}
