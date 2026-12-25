import type {Options} from 'playwright-performance-reporter';
import {nativeChromiumObservers, nativePresenters} from 'playwright-performance-reporter';

// The rule checks nothing, as no observer measures its metric, so the run always fails although every test passes.
// Shared by the reporter and `withPerformance`, measured inside the worker on Playwright's own CDP session
export const performanceOptions: Options = {
  deleteOnFailure: false,
  mode: 'fixture',
  presenters: [
    // Lists the rule under "Unchecked budget rules", which the e2e suite checks
    new nativePresenters.markdownSummaryPresenter({outputDir: './', outputFile: 'example-budget-unchecked-summary.md'}),
  ],
  budgets: {
    // Seeded mistake: `largestContentfulPaint` needs the `webVitals` observer, which is missing below
    rules: [{metric: 'largestContentfulPaint', max: 10_000}],
    onUnchecked: 'fail',
  },
  browsers: {
    chromium: {
      onTest: {
        metrics: [new nativeChromiumObservers.allPerformanceMetrics()],
      },
      onTestStep: {
        metrics: [new nativeChromiumObservers.allPerformanceMetrics()],
      },
    },
  },
};
