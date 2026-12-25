import process from 'node:process';
import {
  test as base,
} from '@playwright/test';
import {
  CleanRunCollector,
} from '../../collectors/clean-run/clean-run.collector';
import {
  describeFailure,
  judgeRun,
  type ObservedRun,
} from '../../helpers/performance/clean-run-verdict';
import {
  baselinePath,
  isUpdateRequested,
  readBaseline,
  writeBaseline,
} from '../../helpers/platform/baseline';
import {
  type CleanRunTest,
  type CleanRunTestOptions,
} from './clean-run.interfaces';

/**
 * Message the test has to fail with, `undefined` if it may pass. The baseline is only looked at for a run that can be judged,
 * so a test that failed keeps its own error and a run that observed nothing accepts nothing.
 *
 * @param run the run without the baseline
 * @param file baseline of the test
 */
function checkRun(run: Omit<ObservedRun, 'baseline'>, file: string): string | undefined {
  const verdict = judgeRun({...run, baseline: []});
  if (verdict.outcome !== 'clean' && verdict.outcome !== 'new-entries') {
    return describeFailure(verdict);
  }

  if (isUpdateRequested(process.env)) {
    writeBaseline(file, run.entries);
    return undefined;
  }

  return describeFailure(judgeRun({...run, baseline: readBaseline(file)}));
}

/**
 * Playwright's `test` whose tests also fail when they pass but their page logged an error, did not catch one,
 * got an HTTP error, failed to send a request or sent the same GET twice at once, unless the baseline of the test accepts it.
 * Combine it with your own with `mergeTests`; the option `cleanRun` turns it off.
 *
 * @example
 * import {test} from 'playwright-clean-run';
 *
 * test('opens the shop', async ({page}) => {
 *   await page.goto('https://shop.com');
 * });
 */
export const test: CleanRunTest = base.extend<CleanRunTestOptions & {cleanRunCheck: void}>({
  cleanRun: [{}, {option: true}],
  // The context outlives this fixture, so everything up to the end of the test has arrived when it is judged
  cleanRunCheck: [async ({cleanRun, context, browserName, baseURL}, use, testInfo) => {
    if (cleanRun === false) {
      await use();
      return;
    }

    const collector = new CleanRunCollector(baseURL);
    collector.observeContext(context);
    await use();

    const failure = checkRun({
      status: testInfo.status,
      expectedStatus: testInfo.expectedStatus,
      browserName,
      pages: collector.pages,
      requests: collector.requests,
      entries: collector.entries,
    }, baselinePath({rootDir: testInfo.config.rootDir, titlePath: testInfo.titlePath, projectName: testInfo.project.name}));
    if (failure !== undefined) {
      throw new Error(failure);
    }
  }, {auto: true}],
});
