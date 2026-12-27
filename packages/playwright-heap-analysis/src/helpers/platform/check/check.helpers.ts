import fs from 'node:fs';
import {
  type CDPSession,
  type JSHandle,
  type Page,
  test,
} from '@playwright/test';
import {
  checkAllowances,
  checkRepetitions,
  countRetainedObjects,
  findRetentionViolations,
  formatRetentionViolations,
} from '../../performance/retention-verdict';
import {
  type RetainedObjects,
} from '../../performance/retention-verdict/retention-verdict.interfaces';
import {
  deleteHeapSnapshot,
  readHeapSnapshot,
  snapshotFileMode,
  writeHeapSnapshot,
} from '../capture';
import {
  chromiumOnlyMessage,
  closedPageMessage,
  defaultRepetitions,
  fallbackSlug,
  replacedContextMessage,
} from './check.consts';
import {
  type RetentionCheckOptions,
  type RetentionCheckResult,
  type RetentionRun,
} from './check.interfaces';

/**
 * Fail when a flow leaves objects of a class, or detached DOM nodes, behind each time it runs
 *
 * @param page Chromium page the flow acts on
 * @param options label, flow and repetitions of the check
 */
export async function expectNoRetainedObjects(page: Page, options: RetentionCheckOptions): Promise<RetentionCheckResult> {
  return runRetentionCheck(page, options, fileName => test.info().outputPath(fileName));
}

/**
 * Compare what the page retains before and after the repetitions of a flow
 *
 * @param page page the flow acts on
 * @param options label, flow and repetitions of the check
 * @param outputPath path of a file in the output folder of the test
 */
export async function runRetentionCheck(page: Page, options: RetentionCheckOptions, outputPath: (fileName: string) => string): Promise<RetentionCheckResult> {
  const {name, flow, repetitions = defaultRepetitions, allow, keepSnapshots = false} = options;
  checkRepetitions(repetitions);
  checkAllowances(allow);
  if (name.trim() === '') {
    throw new Error('name must not be empty');
  }

  const slug = fileSlug(name);
  const manifestPath = outputPath(`${slug}-manifest.json`);
  const snapshotPaths = {before: outputPath(`${slug}-before.heapsnapshot`), after: outputPath(`${slug}-after.heapsnapshot`)};

  const browserVersion = await captureSnapshots(page, {flow, repetitions, snapshotPaths});
  // An existing file would keep its mode
  fs.rmSync(manifestPath, {force: true});
  fs.writeFileSync(manifestPath, JSON.stringify({name, repetitions, browserVersion}), {mode: snapshotFileMode, flag: 'wx'});

  // One after the other, as each snapshot may take up most of the memory
  const before = countSnapshot(snapshotPaths.before);
  const after = countSnapshot(snapshotPaths.after);
  const violations = findRetentionViolations(before, after, {repetitions, allow});
  if (violations.length > 0) {
    const report = formatRetentionViolations(violations, {repetitions, snapshotPaths: [snapshotPaths.before, snapshotPaths.after]});
    throw new Error(`${name} retains objects:\n${report}`);
  }

  if (keepSnapshots) {
    return {repetitions, manifestPath, snapshotPaths};
  }

  // Nothing is left to look into, and the snapshots hold all data of the page
  deleteHeapSnapshot(snapshotPaths.before);
  deleteHeapSnapshot(snapshotPaths.after);
  return {repetitions, manifestPath};
}

/**
 * Part of a file name that holds no separator, so it cannot leave its folder
 *
 * @param name label of the check
 */
function fileSlug(name: string): string {
  const slug = name.toLowerCase().replaceAll(/[^\p{L}\p{N}]+/gu, '-').replaceAll(/^-|-$/g, '');
  return slug === '' ? fallbackSlug : slug;
}

/**
 * Count what a snapshot file retains; a failure says which of the two files it is about
 *
 * @param snapshotPath file to count
 */
function countSnapshot(snapshotPath: string): RetainedObjects {
  const json = readHeapSnapshot(snapshotPath);
  try {
    return countRetainedObjects(json);
  } catch (error) {
    // oxlint-disable-next-line eslint/preserve-caught-error -- its message is all it says, and a cause would print it twice
    throw new Error(`${snapshotPath}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/**
 * Run the flow and take both snapshots
 *
 * @param page page the flow acts on
 * @param run flow, repetitions and files of the snapshots
 */
async function captureSnapshots(page: Page, {flow, repetitions, snapshotPaths}: RetentionRun): Promise<string> {
  let session: CDPSession | undefined;
  let marker: JSHandle | undefined;
  try {
    if (page.isClosed()) {
      throw new Error(closedPageMessage);
    }

    session = await openSession(page);
    const {product} = await session.send('Browser.getVersion');

    // Fills the caches that the first run of a flow creates
    await flow();
    marker = await page.evaluateHandle(() => ({}));
    await settle(page, session);
    await writeHeapSnapshot(session, snapshotPaths.before);

    for (let repetition = 0; repetition < repetitions; repetition++) {
      // eslint-disable-next-line no-await-in-loop -- the runs of a flow act on the same page, one after the other
      await flow();
    }

    await settle(page, session);
    await checkContext(marker);
    await writeHeapSnapshot(session, snapshotPaths.after);
    // Again, as a reload the flow did not wait for may commit after the check above and leave a snapshot of the new page
    await checkContext(marker);
    return product;
  } catch (error) {
    // Whatever failed on a closed page failed because of that
    throw page.isClosed() ? new Error(closedPageMessage) : error;
  } finally {
    // A failed clean-up neither changes the result nor hides the error above
    await Promise.allSettled([marker?.dispose(), session?.detach()]);
  }
}

/**
 * Session to take the snapshots with
 *
 * @param page page to attach to
 */
async function openSession(page: Page): Promise<CDPSession> {
  try {
    return await page.context().newCDPSession(page);
  } catch (error) {
    throw new Error(chromiumOnlyMessage, {cause: error});
  }
}

/**
 * Reject a page whose objects are gone, as their absence would look like a flow that retains nothing
 *
 * @param marker object created before the first snapshot
 */
async function checkContext(marker: JSHandle): Promise<void> {
  try {
    await marker.evaluate(() => true);
  } catch {
    // The handle is only lost along with its context
    throw new Error(replacedContextMessage);
  }
}

/**
 * Free what only waits for a collection or is kept by the console, so the snapshot holds what the page itself retains
 *
 * @param page page to settle
 * @param session session of the page
 */
async function settle(page: Page, session: CDPSession): Promise<void> {
  // A round trip lets the events of the flow arrive before the console is cleared
  await page.evaluate(() => true);
  await session.send('Runtime.discardConsoleEntries');
  await session.send('HeapProfiler.collectGarbage');
}
