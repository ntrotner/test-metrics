import type {Options} from 'playwright-performance-reporter';
import {nativeChromiumObservers, nativePresenters} from 'playwright-performance-reporter';

// The committed baseline holds one seeded difference, so every run reports `features.newCheckout: false → true`
export const performanceOptions: Options = {
  deleteOnFailure: false,
  mode: 'fixture',
  presenters: [
    new nativePresenters.stateComparisonPresenter({
      baselineFile: './tests-app-state/state-baseline.json',
      outputDir: './',
      outputFile: 'example-state-comparison.json',
      ignorePaths: ['session.*'],
      failOnDiff: false,
    }),
  ],
  browsers: {
    chromium: {
      onTest: {
        metrics: [new nativeChromiumObservers.appState({expression: 'window.__appState'})],
      },
      onTestStep: {
        metrics: [new nativeChromiumObservers.appState({expression: 'window.__appState'})],
      },
    },
  },
};
