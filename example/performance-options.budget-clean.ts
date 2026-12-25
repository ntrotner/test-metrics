import type {Options} from 'playwright-performance-reporter';
import {nativeChromiumObservers, nativePresenters} from 'playwright-performance-reporter';

// Several observers, of which only the first measures the metric of the rules, make one execution, so no rule is unchecked
const metrics = [
  new nativeChromiumObservers.allPerformanceMetrics(),
  new nativeChromiumObservers.usedJsHeapSize(),
  new nativeChromiumObservers.totalJsHeapSize(),
];

// Both rules have values, so the run passes and the e2e suite allows no line about an unchecked rule.
// Shared by the reporter and `withPerformance`, measured inside the worker on Playwright's own CDP session
export const performanceOptions: Options = {
  deleteOnFailure: false,
  mode: 'fixture',
  presenters: [
    new nativePresenters.jsonAggregatePresenter({outputDir: './', outputFile: 'example-budget-clean.json'}),
  ],
  budgets: {
    rules: [
      // No page of this example comes near 1 TB of JS heap
      {metric: 'JSHeapUsedSize', max: 1e12},
      // Skipped, as there is no `comparisonPresenter` to give it a baseline. A skipped rule is not an unchecked one
      {metric: 'JSHeapUsedSize', relative: {max: 0.5}},
    ],
    onUnchecked: 'fail',
  },
  browsers: {
    chromium: {
      onTest: {metrics},
      onTestStep: {metrics},
    },
  },
};
