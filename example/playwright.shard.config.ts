import path from 'node:path';
import {defineConfig, devices} from '@playwright/test';
import type {Options} from 'playwright-performance-reporter';
import {nativeChromiumObservers, nativePresenters} from 'playwright-performance-reporter';

// Every shard writes into its own folder, as every shard of a CI run does on its own machine;
// `playwright-performance-reporter merge` reads these folders. Set by `test:shard` and scripts/e2e.mjs.
const outputDir = process.env.SHARD_OUTPUT_DIR ?? './';

const comparisonPresenter = new nativePresenters.comparisonPresenter({
  historyDir: path.join(outputDir, 'performance-history-shard'),
  outputDir,
  visualReportOutputFile: 'example-shard-comparison.html',
  jsonReportOutputFile: 'example-shard-comparison.json',
  requiredMetrics: ['JSHeapUsedSize'],
});

const PlaywrightPerformanceReporterOptions: Options = {
  deleteOnFailure: false,
  // Groups the records of the shards of one run; GitHub Actions and GitLab set it on their own
  metadata: {ciRunId: process.env.SHARD_RUN_ID ?? 'local-shard-example'},
  presenters: [
    new nativePresenters.jsonAggregatePresenter({outputDir, outputFile: 'example-shard-aggregate.json'}),
    comparisonPresenter,
    new nativePresenters.markdownSummaryPresenter({outputDir, outputFile: 'example-shard-summary.md', comparison: comparisonPresenter}),
  ],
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

export default defineConfig({
  testDir: './tests-shard',
  fullyParallel: false,
  workers: 1,
  reporter: [
    ['list'],
    ['json', {outputFile: path.join(outputDir, 'example-shard-results.json')}],
    ['playwright-performance-reporter', PlaywrightPerformanceReporterOptions],
  ],
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        launchOptions: {
          args: ['--remote-debugging-port=9222'],
        },
      },
    },
  ],
});
