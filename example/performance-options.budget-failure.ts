import type {Options} from 'playwright-performance-reporter';
import {nativeChromiumObservers, nativePresenters} from 'playwright-performance-reporter';

/**
 * Records new baseline runs into `committedBaselineDir` instead of failing, e.g. after the format of the records changed
 */
export const recordBaseline = process.env.RECORD_BASELINE === '1';

/**
 * Past runs of the page without the seeded regression, committed to the repository
 */
export const committedBaselineDir = './tests-budget-failure/performance-baseline';

/**
 * Working copy of the committed runs, reset before every run, so the failing runs never become the baseline
 */
export const historyDir = './performance-history-budget-failure';

const comparisonPresenter = new nativePresenters.comparisonPresenter({
  historyDir: recordBaseline ? committedBaselineDir : historyDir,
  outputDir: './',
  visualReportOutputFile: 'example-budget-failure-comparison.html',
  jsonReportOutputFile: 'example-budget-failure-comparison.json',
  minBaselineRuns: 3,
  // Recording keeps the latest three runs as the new baseline
  ...(recordBaseline ? {maxHistoryRuns: 3} : {}),
});

// The budgets can never be met, so the run always fails although every test passes.
// The e2e suite expects exactly that: the run is successful only if both budgets fail it.
// Shared by the reporter and `withPerformance`, measured inside the worker on Playwright's own CDP session
export const performanceOptions: Options = {
  deleteOnFailure: false,
  mode: 'fixture',
  presenters: [
    new nativePresenters.jsonAggregatePresenter({outputDir: './', outputFile: 'example-budget-failure.json'}),
    comparisonPresenter,
    // A testcase of the test with a <failure> for every budget violation, which the e2e suite checks
    new nativePresenters.junitPresenter({outputDir: './', outputFile: 'example-budget-failure-junit.xml'}),
  ],
  budgets: recordBaseline ? undefined : {
    rules: [
      // Every page uses more than one byte of JS heap
      {metric: 'JSHeapUsedSize', max: 1},
      // The test retains more JS heap than the committed baseline runs, far beyond the allowed 50%
      {metric: 'JSHeapUsedSize', relative: {max: 0.5}},
    ],
  },
  browsers: {
    chromium: {
      // Test and step are both measured, so a single missed measurement can't let the run pass
      onTest: {
        metrics: [new nativeChromiumObservers.allPerformanceMetrics()],
      },
      onTestStep: {
        metrics: [new nativeChromiumObservers.allPerformanceMetrics()],
      },
    },
  },
};
