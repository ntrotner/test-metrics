import {
  constants,
} from 'node:buffer';
import fs from 'node:fs';
import {
  chunkEvent,
  snapshotFileMode,
} from './capture.consts';
import {
  type SnapshotSession,
} from './capture.interfaces';

/**
 * Take a heap snapshot of the page straight into a file, without holding it in memory
 *
 * @param session session of the page
 * @param snapshotPath file to create, or to replace, in an existing folder
 */
export async function writeHeapSnapshot(session: SnapshotSession, snapshotPath: string): Promise<void> {
  try {
    // An existing file would keep its mode, and a link would be followed
    fs.rmSync(snapshotPath, {force: true});
    const file = fs.openSync(snapshotPath, 'wx', snapshotFileMode);
    try {
      await streamHeapSnapshot(session, file);
    } finally {
      fs.closeSync(file);
    }
  } catch (error) {
    throw captureError(`could not write heap snapshot ${snapshotPath}`, error);
  }
}

/**
 * Append the chunks of one snapshot to an open file
 *
 * @param session session of the page
 * @param file descriptor of the file
 */
async function streamHeapSnapshot(session: SnapshotSession, file: number): Promise<void> {
  const failure: {error?: Error} = {};
  const writeChunk = ({chunk}: {chunk: string}) => {
    // A snapshot with a gap is of no use, so nothing follows a failed write
    if (failure.error !== undefined) {
      return;
    }

    try {
      fs.writeFileSync(file, chunk);
    } catch (error) {
      // An error thrown in a listener would crash the worker instead of failing the check
      failure.error = error instanceof Error ? error : new Error(String(error));
    }
  };

  session.on(chunkEvent, writeChunk);
  try {
    // Chunks are sent before the command returns
    await session.send('HeapProfiler.takeHeapSnapshot', {reportProgress: false, captureNumericValue: false});
  } finally {
    session.off(chunkEvent, writeChunk);
  }

  if (failure.error !== undefined) {
    throw failure.error;
  }
}

/**
 * Error that says which file failed and why; the original is not kept as its cause, so nothing it carries gets printed
 *
 * @param action what failed, with the path of the file
 * @param error what was thrown
 */
function captureError(action: string, error: unknown): Error {
  return new Error(`${action}: ${error instanceof Error ? error.message : String(error)}`);
}

/**
 * Read a snapshot for the parser, which needs it as one string
 *
 * @param snapshotPath file written by {@link writeHeapSnapshot}
 */
export function readHeapSnapshot(snapshotPath: string): string {
  try {
    if (fs.statSync(snapshotPath).size > constants.MAX_STRING_LENGTH) {
      throw new Error('too large to read as one string');
    }

    return fs.readFileSync(snapshotPath, 'utf8');
  } catch (error) {
    throw captureError(`could not read heap snapshot ${snapshotPath}`, error);
  }
}

/**
 * Delete a snapshot; a file that stays has to fail the check, as it holds the memory of the page
 *
 * @param snapshotPath file written by {@link writeHeapSnapshot}
 */
export function deleteHeapSnapshot(snapshotPath: string): void {
  try {
    fs.rmSync(snapshotPath, {force: true});
  } catch (error) {
    throw captureError(`could not delete heap snapshot ${snapshotPath}`, error);
  }
}
