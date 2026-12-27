import process from 'node:process';
import {
  test as base,
  type TestInfo,
} from '@playwright/test';
import {
  Logger,
} from '@test-metrics/core';
import {
  CleanRunCollector,
} from '../../collectors/clean-run/clean-run.collector';
import {
  parseExtraKinds,
} from '../../helpers/performance/clean-run-entry';
import {
  describeFailure,
  judgeRun,
  type CleanRunVerdict,
  type ObservedRun,
} from '../../helpers/performance/clean-run-verdict';
import {
  compileIgnoreRules,
} from '../../helpers/performance/ignore';
import {
  baselinePath,
  isUpdateRequested,
  readBaseline,
  writeBaseline,
} from '../../helpers/platform/baseline';
import {
  type CleanRunTest,
  type CleanRunTestFixtures,
  type CleanRunTestOptions,
} from './clean-run.interfaces';

/**
 * Says how many entries of a judged test did not count, but not which, before anything it may fail with
 *
 * @param verdict verdict without the baseline
 * @param count distinct ignored entries
 * @param testInfo gets the annotation
 */
function reportIgnored(verdict: CleanRunVerdict, count: number, testInfo: TestInfo): void {
  if (verdict.outcome === 'not-judged' || count === 0) {
    return;
  }

  const description = `${count} entries ignored`;
  Logger.info(description);
  testInfo.annotations.push({type: 'clean-run-ignored', description});
}

/**
 * Message the test has to fail with, `undefined` if it may pass. The baseline is only looked at for a run that can be judged,
 * so a test that failed keeps its own error and a run that observed nothing accepts nothing.
 *
 * @param run the run without the baseline and the ignored entries
 * @param ignoredCount distinct ignored entries
 * @param testInfo names the baseline and gets the annotation
 */
function checkRun(run: Omit<ObservedRun, 'baseline'>, ignoredCount: number, testInfo: TestInfo): string | undefined {
  const verdict = judgeRun({...run, baseline: []});
  reportIgnored(verdict, ignoredCount, testInfo);
  if (verdict.outcome !== 'clean' && verdict.outcome !== 'new-entries') {
    return describeFailure(verdict);
  }

  const file = baselinePath({rootDir: testInfo.config.rootDir, titlePath: testInfo.titlePath, projectName: testInfo.project.name});
  if (isUpdateRequested(process.env)) {
    writeBaseline(file, run.entries);
    return undefined;
  }

  return describeFailure(judgeRun({...run, baseline: readBaseline(file)}));
}

/**
 * Playwright's `test` whose tests also fail when they pass but their page logged an error, did not catch one,
 * got an HTTP error, failed to send a request or sent the same GET twice at once, unless the baseline of the test accepts it.
 * Combine it with your own with `mergeTests`; the option `cleanRun` ignores entries, enables
 * more kinds of them or turns it off, and the fixture `watchContext` checks contexts the test creates itself.
 *
 * @example
 * import {test} from 'playwright-clean-run';
 *
 * test('opens the shop', async ({page}) => {
 *   await page.goto('https://shop.com');
 * });
 */
export const test: CleanRunTest = base.extend<CleanRunTestOptions & CleanRunTestFixtures>({
  cleanRun: [{}, {option: true}],
  // The context of the test outlives this fixture, so everything up to the end of the test has arrived when it is judged
  watchContext: [async ({cleanRun, context, browserName, baseURL}, use, testInfo) => {
    if (cleanRun === false) {
      await use(() => {
        // Nothing is checked, so any context is fine
      });
      return;
    }

    // Both throw before the test starts, so neither a pattern that ignores everything nor a misspelled kind passes one
    const ignoreEntries = compileIgnoreRules(cleanRun.ignore);
    const extraKinds = parseExtraKinds(cleanRun.extraKinds);
    const collector = new CleanRunCollector(baseURL, extraKinds);
    collector.observeContext(context);
    try {
      await use(furtherContext => {
        collector.watchContext(furtherContext);
      });

      const {kept, ignoredCount} = ignoreEntries(collector.entries);
      const failure = checkRun({
        status: testInfo.status,
        expectedStatus: testInfo.expectedStatus,
        browserName,
        pages: collector.pages,
        requests: collector.requests,
        entries: kept,
      }, ignoredCount, testInfo);
      if (failure !== undefined) {
        throw new Error(failure);
      }
    } finally {
      collector.detach();
    }
  }, {auto: true}],
});
