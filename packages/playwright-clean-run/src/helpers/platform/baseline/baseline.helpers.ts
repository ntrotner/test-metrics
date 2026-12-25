import fs from 'node:fs';
import path from 'node:path';
import {
  md5,
} from '@test-metrics/core';
import {
  distinctEntries,
  isAcceptedEntry,
  type CleanRunEntry,
} from '../../performance/clean-run-entry';
import {
  baselineVersion,
  hashLength,
  jsonIndentation,
  maxProjectLength,
  maxTitleLength,
} from './baseline.consts';
import {
  type BaselineTest,
} from './baseline.interfaces';

/**
 * Makes a name part of a file name on every system
 *
 * @param name title or project
 * @param maxLength characters to keep
 */
function slugify(name: string, maxLength: number): string {
  return name.replaceAll(/[^\w-]+/g, '-').replaceAll(/^-+|-+$/g, '').slice(0, maxLength);
}

/**
 * File with the accepted entries of a test in a project, in a folder next to its spec file. It is the same on every system.
 *
 * @param test the spec file comes from its title path, as `testInfo.file` is where `test()` is called, which may be a helper that several spec files share
 */
export function baselinePath({rootDir, titlePath, projectName}: BaselineTest): string {
  const [specFile = '', ...titles] = titlePath;
  const hash = md5(JSON.stringify([...titles, projectName])).slice(0, hashLength);
  const name = [slugify(titles.at(-1) ?? '', maxTitleLength), hash, slugify(projectName, maxProjectLength)].filter(part => part !== '').join('-');
  return path.join(`${path.resolve(rootDir, specFile)}-clean-run`, `${name}.json`);
}

/**
 * Whether the entries of this run are to be accepted. Playwright's `--update-snapshots` has no say in it, as it is a habit for screenshots.
 *
 * @param environment environment of the worker
 * @throws if CI asks for it, whatever `CI` is set to, as a run that accepts its own errors checks nothing
 */
export function isUpdateRequested(environment: NodeJS.ProcessEnv): boolean {
  if (environment['UPDATE_CLEAN_RUN_BASELINE'] !== '1') {
    return false;
  }

  if ((environment['CI'] ?? '') !== '') {
    throw new Error('UPDATE_CLEAN_RUN_BASELINE=1 is refused, as CI is set. Accept entries locally and commit the baseline; CI only compares.');
  }

  return true;
}

/**
 * Accepted entries of a test in the order of the file, none if there is no file
 *
 * @param file path of {@link baselinePath}
 * @throws with the path and the reason, but never the content, which may be anything
 */
export function readBaseline(file: string): CleanRunEntry[] {
  let content: string;
  try {
    content = fs.readFileSync(file, 'utf8');
  } catch (error) {
    const code = error instanceof Error && 'code' in error ? String(error.code) : 'unknown error';
    // Every other error would accept a run nobody compared
    if (code === 'ENOENT') {
      return [];
    }

    throw readError(file, code);
  }

  return parseBaseline(file, content);
}

/**
 * Checks every step of the file, as people edit and merge it
 *
 * @param file path for the message
 * @param content text of the file
 */
function parseBaseline(file: string, content: string): CleanRunEntry[] {
  let baseline: unknown;
  try {
    baseline = JSON.parse(content);
  } catch {
    // The error of the parser quotes the content
    throw readError(file, 'it is not valid JSON');
  }

  if (typeof baseline !== 'object' || baseline === null || !('version' in baseline) || baseline.version !== baselineVersion) {
    throw readError(file, `its version is not ${baselineVersion}`);
  }

  if (!('entries' in baseline) || !Array.isArray(baseline.entries)) {
    throw readError(file, 'its entries are not a list');
  }

  return baseline.entries.map((entry: unknown, index) => {
    if (!isAcceptedEntry(entry)) {
      throw readError(file, `entry ${index + 1} has no known kind or no text`);
    }

    return {kind: entry.kind, text: entry.text};
  });
}

/**
 * Error without a cause, which Playwright would print with whatever it quotes
 *
 * @param file path of the baseline
 * @param reason why it is of no use
 */
function readError(file: string, reason: string): Error {
  return new Error(`playwright-clean-run could not read the baseline ${file}: ${reason}`);
}

/**
 * Accepts the entries of a run, or deletes the file if there are none. The old file is not read, so a malformed one is replaced as well.
 *
 * @param file path of {@link baselinePath}
 * @param entries masked entries of the run
 */
export function writeBaseline(file: string, entries: readonly CleanRunEntry[]): void {
  if (entries.length === 0) {
    fs.rmSync(file, {force: true});
    return;
  }

  const baseline = {version: baselineVersion, entries: distinctEntries(entries).map(({kind, text}) => ({kind, text}))};
  fs.mkdirSync(path.dirname(file), {recursive: true});
  fs.writeFileSync(file, `${JSON.stringify(baseline, undefined, jsonIndentation)}\n`);
}
