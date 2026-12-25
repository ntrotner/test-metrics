import {
  test as base,
} from '@playwright/test';
import {
  CleanRunCollector,
} from '../../collectors/clean-run/clean-run.collector';
import {
  describeFailure,
  judgeRun,
} from '../../helpers/performance/clean-run-verdict';
import {
  type CleanRunTest,
  type CleanRunTestOptions,
} from './clean-run.interfaces';

/**
 * Playwright's `test` whose tests also fail when they pass but their page logged an error, did not catch one,
 * got an HTTP error, failed to send a request or sent the same GET twice at once.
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

    const failure = describeFailure(judgeRun({
      status: testInfo.status,
      expectedStatus: testInfo.expectedStatus,
      browserName,
      pages: collector.pages,
      requests: collector.requests,
      entries: collector.entries,
      baseline: [],
    }));
    if (failure !== undefined) {
      throw new Error(failure);
    }
  }, {auto: true}],
});
