import {defineConfig, devices} from '@playwright/test';
import type {Options} from 'playwright-performance-reporter';
import {nativeChromiumObservers, nativePresenters} from 'playwright-performance-reporter';
import {pageSummary} from './snapshot-observer';

const comparisonPresenter = new nativePresenters.comparisonPresenter({
  historyDir: './performance-history',
  outputDir: './',
  visualReportOutputFile: 'example-comparison.html',
  jsonReportOutputFile: 'example-comparison.json',
  bandPercentile: 0.15
});

const PlaywrightPerformanceReporterOptions: Options = {
  deleteOnFailure: false,
  maxListeners: 10,
  // Lets the pageSummary observer record its JSON snapshot next to the metrics of each step
  snapshots: {enabled: true},
  presenters: [
    new nativePresenters.jsonChunkPresenter({outputDir: './', outputFile: 'example-json-writer.json'}),
    new nativePresenters.jsonAggregatePresenter({outputDir: './', outputFile: 'example-json-aggregate.json'}),
    new nativePresenters.chartPresenter({outputDir: './', outputFile: 'example-chart-presenter.html'}),
    comparisonPresenter,
    new nativePresenters.markdownSummaryPresenter({outputDir: './', outputFile: 'example-summary.md', comparison: comparisonPresenter}),
    new nativePresenters.waterfallPresenter({outputDir: './', outputFile: 'example-waterfall.html'}),
    new nativePresenters.junitPresenter({outputDir: './', outputFile: 'example-junit.xml'}),
    new nativePresenters.csvPresenter({outputDir: './', outputFile: 'example-csv.csv'}),
    new nativePresenters.otlpPresenter({file: 'example-otlp.json'})
  ],
  budgets: {
    // Fails the run if any test or step exceeds the threshold, which is set high to keep the example green
    rules: [
      {metric: 'largestContentfulPaint', max: 10000},
      // Fails a step whose LCP is more than twice its median of the previous runs in performance-history.
      // Skipped until three runs exist, and tolerant, as the example measures a live website.
      {metric: 'largestContentfulPaint', relative: {max: 1}, namePattern: 'Go to *'},
    ],
  },
  browsers: {
    chromium: {
      onTest: {
        metrics: [
          new nativeChromiumObservers.allPerformanceMetrics(),
          new nativeChromiumObservers.webVitals(),
          new nativeChromiumObservers.navigationTiming(),
          new nativeChromiumObservers.resourceTiming()
        ],
      },
      onTestStep: {
        metrics: [
          new nativeChromiumObservers.allPerformanceMetrics(),
          new nativeChromiumObservers.cpuProfiler({triggerGarbageCollectionOnObserve: false}),
          new nativeChromiumObservers.coverage(),
          new nativeChromiumObservers.webVitals({attribution: true}),
          new nativeChromiumObservers.navigationTiming(),
          new nativeChromiumObservers.resourceTiming(),
          new nativeChromiumObservers.longTasks(),
          new nativeChromiumObservers.traceCapture({outputDir: './traces'}),
          new nativeChromiumObservers.longAnimationFrames(),
          new nativeChromiumObservers.networkActivity({har: {outputDir: './har', filePrefix: 'step'}}),
          new nativeChromiumObservers.eventLog({outputDir: './event-logs', filePrefix: 'step'}),
          new nativeChromiumObservers.storeActions(),
          pageSummary
        ],
      },
      sampling: {
        metrics: [
          {
            samplingTimeoutInMilliseconds: 1000,
            metric: new nativeChromiumObservers.allPerformanceMetrics(),
          },
          {
            samplingTimeoutInMilliseconds: 1000,
            metric: new nativeChromiumObservers.networkActivity({includeDetailsInSampling: false, triggerGarbageCollectionOnObserve: false}),
          },
          {
            samplingTimeoutInMilliseconds: 1000,
            metric: new nativeChromiumObservers.longTasks(),
          }
        ]
      }
    }
  }
}

export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: 1,
  reporter: [
    ['list'],
    ['playwright-performance-reporter', PlaywrightPerformanceReporterOptions]
  ],
  use: {
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        launchOptions: {
          args: [
            '--remote-debugging-port=9222',
            '--js-flags="--predictable-gc-schedule --gc-interval=250"'
          ]
        }
      },
    },
  ],
});
