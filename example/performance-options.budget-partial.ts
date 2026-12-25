import type {Options} from 'playwright-performance-reporter';
import {nativePresenters} from 'playwright-performance-reporter';
import {seededMetric} from './seeded-metric-observer';

// The rule checks one of two executions of a step, which is reported but never fails the run, not even with `onUnchecked: 'fail'`.
// Shared by the reporter and `withPerformance`, measured inside the worker on Playwright's own CDP session
export const performanceOptions: Options = {
  deleteOnFailure: false,
  mode: 'fixture',
  presenters: [
    // Lists the rule under "Unchecked budget rules", which the e2e suite checks
    new nativePresenters.markdownSummaryPresenter({outputDir: './', outputFile: 'example-budget-partial-summary.md'}),
  ],
  budgets: {
    rules: [{metric: 'exampleSeededMetric', max: 10}],
    onUnchecked: 'fail',
  },
  browsers: {
    chromium: {
      onTest: {
        metrics: [seededMetric],
      },
      onTestStep: {
        metrics: [seededMetric],
      },
    },
  },
};
