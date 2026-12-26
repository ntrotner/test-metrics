# test-metrics

[![Release](https://github.com/ntrotner/test-metrics/actions/workflows/release.yml/badge.svg)](https://github.com/ntrotner/test-metrics/actions/workflows/release.yml)
[![codecov](https://codecov.io/github/ntrotner/test-metrics/graph/badge.svg?token=3UGRT92UT9)](https://codecov.io/github/ntrotner/test-metrics)
[![e2e](https://img.shields.io/github/actions/workflow/status/ntrotner/test-metrics/e2e.yml?branch=main&label=Playwright%201.50.0%20%7C%201.58.2%20%7C%20latest)](https://github.com/ntrotner/test-metrics/actions/workflows/e2e.yml)
[![version](https://img.shields.io/npm/v/playwright-performance-reporter.svg?style=flat-square)](https://www.npmjs.com/package/playwright-performance-reporter)

> Performance metrics for browser tests. This repository is the pnpm workspace of [**playwright-performance-reporter**](#playwright-performance-reporter), of [**playwright-heap-analysis**](packages/playwright-heap-analysis/README.md), a memory leak check for plain Playwright tests, of [**playwright-clean-run**](packages/playwright-clean-run/README.md), which fails a passing test on new page errors and needless requests (neither released yet), and of the packages they are built from.

Looking for the reporter? Install it with `npm install --save-dev playwright-performance-reporter` and continue with the [Quick start](#quick-start).

## Contents

- [Packages](#packages)
- [playwright-performance-reporter](#playwright-performance-reporter)
  - [Showcase](#showcase)
  - [Install](#install)
  - [Quick start](#quick-start)
  - [How it works](#how-it-works)
  - [Configuration reference](#configuration-reference)
  - [Chromium observers](#chromium-observers)
  - [Presenters](#presenters)
  - [Output format](#output-format)
  - [Extending](#extending)
  - [Browser support and limitations](#browser-support-and-limitations)
  - [Troubleshooting / FAQ](#troubleshooting--faq)
  - [Agent skill](#agent-skill)
- [Catching weak tests](#catching-weak-tests)
- [Development](#development)
- [License](#license)

## Packages

| Package | Published | Description |
|---------|-----------|-------------|
| [`playwright-performance-reporter`](packages/playwright-performance-reporter/) | [npm](https://www.npmjs.com/package/playwright-performance-reporter) | The Playwright reporter, the `./worker` entry point for multiple workers and the fixture mode, the `playwright-performance-reporter merge` command for sharded runs, the public API and the [JSON Schemas](#json-schemas) of its JSON reports. Documented [below](#playwright-performance-reporter). |
| [`playwright-heap-analysis`](packages/playwright-heap-analysis/) | not released yet | `expectNoRetainedObjects`, which fails a plain Playwright test when repeating a flow piles up objects of a class or detached DOM nodes. Needs no reporter and no debugging port. Documented in its [own README](packages/playwright-heap-analysis/README.md). |
| [`playwright-clean-run`](packages/playwright-clean-run/) | not released yet | A Playwright `test` that also fails when it passes but its page produced a console or page error, an HTTP error, a failed request or a concurrent duplicate GET that is not in its committed baseline. Needs no reporter and no debugging port. Documented in its [own README](packages/playwright-clean-run/README.md). |
| [`@test-metrics/core`](packages/core/) | private | Types and helpers shared by all packages, including the parser of heap snapshots. Imports neither Playwright nor the DevTools protocol. |
| [`@test-metrics/metrics-engine`](packages/metrics-engine/) | private | Browser clients, metric observers and plugins that measure via the Chrome DevTools Protocol, and the `Options` of the reporter. |
| [`@test-metrics/presenters`](packages/presenters/) | private | Presenters that write the collected metrics as JSON, Markdown and HTML reports. |

`metrics-engine` and `presenters` build on `core`, `playwright-performance-reporter` on all three, `playwright-heap-analysis` and `playwright-clean-run` on `core` alone. The private packages are not published: the build of a published package inlines the ones it uses, and the package root of `playwright-performance-reporter` re-exports their observers, plugins, presenters and types. [Fallow](#fallow) enforces the directions between the packages, see [Adding a package](#adding-a-package):

- `core` imports no other package of the workspace.
- `metrics-engine` and `presenters` import only `core`; the specs and fixtures of `metrics-engine` may also import `presenters`.
- `playwright-heap-analysis` and `playwright-clean-run` import only `core`.
- A private package never imports a published one and uses no Playwright.
- Published packages never depend on each other.

## playwright-performance-reporter

> A Playwright reporter that collects performance metrics from the browser dev tools (Chrome DevTools Protocol) while your tests run, and writes them as JSON, interactive HTML charts and run-over-run regression reports.

- **No test instrumentation.** The reporter collects metrics per `test()` and per `test.step()`. Your specs need no extra code.
- **Built-in observers.** JS heap, CDP performance counters, CPU profile summary, Web Vitals, navigation timing (TTFB), long tasks and Total Blocking Time, long animation frames with script attribution, User Timing marks and measures, the actions a Redux DevTools store dispatches (NgRx, NGXS, Zustand), network activity with HAR export and third party breakdown, per-resource timing, Chrome traces for the DevTools Performance panel, heap snapshots, allocation sampling, memory leak detection and unused JS and CSS per step.
- **Budgets.** Fail the run when a metric crosses a threshold, e.g. LCP above 2.5 s, or grows more than a percentage above the baseline of previous runs.
- **Sampling.** Polls metrics at a fixed interval during long tests and steps.
- **Presenters.** Streamed JSON, aggregated JSON, timeline JSON, a Chart.js HTML report and a comparison against previous runs.
- **Extensible.** Add your own observer for any CDP call, or your own presenter for any output format.
- **Agent skill.** A skill for coding agents ships with the package: what the reporter can measure and report, and how to trace a regression to its cause. See [Agent skill](#agent-skill).

### Showcase

The screenshots and snippets below come from the runnable simulation in [`example/`](example/) (`cd example && pnpm run test`).

#### `chartPresenter`: interactive HTML report

The report shows a summary card (average, min, max, data points) for every numeric metric of the selected test:

![Chart presenter: metrics summary cards](docs/images/chart-presenter-summary.png)

It also has a timeline chart for any test and metric, with one line per test execution:

![Chart presenter: JSHeapUsedSize timeline of a test](docs/images/chart-presenter.png)

#### `comparisonPresenter`: regression tracking across runs

It plots each test step and metric across all stored runs. The plot shows the per-run median, a percentile band, and the current run highlighted. A machine-readable verdict goes into a JSON report.

![Comparison presenter: JS heap of a step across runs](docs/images/comparison-presenter.png)

#### `jsonChunkPresenter`: raw data export

This is the stop measurement of a `test.step('Open profile', ...)`. It is trimmed: there are 36 `allPerformanceMetrics` keys, and only a few are shown. The full schema is under [Output format](#output-format).

```json
[
  {
    "a30a6eba6312f6b87ea5-0d3741cd336b023b92f5": {
      "f4680568daecac45b5b5db3d4d7684ee": {
        "name": "Open profile",
        "startMetrics": [],
        "stopMetrics": [
          {
            "metric": { "Nodes": 7951, "LayoutCount": 12, "ScriptDuration": 0.270781, "TaskDuration": 0.979239, "JSHeapUsedSize": 8311228, "JSHeapTotalSize": 14450688 },
            "id": "477964E0C1FD6E5AF8D103988E967CB4",
            "type": "page",
            "title": "ntrotner (Nikita Trotner) · GitHub",
            "url": "https://github.com/ntrotner"
          },
          {
            "metric": { "cpuProfileDuration": 1264.311, "cpuProfileSampleCount": 1161, "cpuProfileActiveTime": 974.427, "cpuProfileScriptTime": 366.587, "cpuProfileGarbageCollectorTime": 13.046, "cpuProfileProgramTime": 594.794, "cpuProfileIdleTime": 285 },
            "id": "477964E0C1FD6E5AF8D103988E967CB4",
            "type": "page",
            "url": "https://github.com/ntrotner"
          },
          {
            "metric": { "largestContentfulPaint": 1380, "firstContentfulPaint": 1216, "cumulativeLayoutShift": 0.0000069, "interactionToNextPaint": 0 },
            "id": "477964E0C1FD6E5AF8D103988E967CB4",
            "type": "page",
            "url": "https://github.com/ntrotner"
          }
        ],
        "samplingMetrics": [],
        "startMeasurement": 1790507976250,
        "endMeasurement": 1790507976269,
        "endMeasurementOffset": 19
      }
    }
  }
]
```

### Install

```bash
npm install --save-dev playwright-performance-reporter
# or
yarn add --dev playwright-performance-reporter
```

Requirements:

- Node.js `>= 22`
- `@playwright/test` 1.50 or later (1.x). Every pull request, push to `main` and a weekly run test against 1.50.0, 1.58.2 and the latest 1.x.
- Chromium. Other browsers run, but no metrics are collected for them (see [limitations](#browser-support-and-limitations)).

The package is ESM-only (`"type": "module"`).

### Quick start

This is a complete `playwright.config.ts`. Three parts are required:

1. `workers: 1` and `fullyParallel: false`. All browsers would share one debugging port. To run multiple workers, see [Multiple workers](#multiple-workers).
2. A project whose `use` comes from a `devices[...]` preset. The preset sets `defaultBrowserType`, and the reporter uses it to detect the browser.
3. `--remote-debugging-port=<port>` in `launchOptions.args`. The reporter reads the port from there.

```ts
// playwright.config.ts
import {defineConfig, devices} from '@playwright/test';
import {nativeChromiumObservers, nativePresenters, type Options} from 'playwright-performance-reporter';

const performanceReporterOptions: Options = {
  deleteOnFailure: false,
  presenters: [
    new nativePresenters.jsonChunkPresenter({outputDir: './', outputFile: 'performance.json'}),
    new nativePresenters.chartPresenter({outputDir: './', outputFile: 'performance.html'}),
  ],
  browsers: {
    chromium: {
      onTestStep: {
        metrics: [new nativeChromiumObservers.allPerformanceMetrics()],
      },
      sampling: {
        metrics: [{samplingTimeoutInMilliseconds: 1000, metric: new nativeChromiumObservers.usedJsHeapSize()}],
      },
    },
  },
};

export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  workers: 1,
  reporter: [
    ['list'],
    ['playwright-performance-reporter', performanceReporterOptions],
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
```

Step metrics are only recorded for `test.step()` blocks:

```ts
// tests/example.spec.ts
import {test} from '@playwright/test';

test('open profile', async ({page}) => {
  await test.step('Navigate', async () => {
    await page.goto('https://github.com/ntrotner');
  });
});
```

Run `npx playwright test`. You get `performance.json` and `performance.html` in the working directory.

A more complete setup is in [`example/playwright.config.ts`](example/playwright.config.ts). It configures nine presenters, sampling, CPU profiling, Web Vitals, long tasks and network activity with HAR files.

### How it works

```text
onTestBegin   ─► run `onTest.metrics`      onStart    ─► chunk with startMetrics  ─┐
                 start sampling timers                                             │
onStepBegin   ─► run `onTestStep.metrics`  onStart    ─► chunk with startMetrics   │
every N ms    ─► run `sampling.metrics`    onSampling ─► chunk with samplingMetrics├─► every presenter.write(chunk)
onStepEnd     ─► run `onTestStep.metrics`  onStop     ─► chunk with stopMetrics    │
onTestEnd     ─► run `onTest.metrics`      onStop     ─► chunk with stopMetrics   ─┘
onEnd         ─► presenter.close(); and presenter.delete() if the run failed and deleteOnFailure is true
```

- The reporter connects to the browser over CDP on the port from `launchOptions.args`. It measures **every CDP target**: pages, iframes, workers and so on. Each target becomes one `TargetMetric` entry.
- Before an observer is called on a target, the observer's `plugins` run on that target, for example to enable a CDP domain or force garbage collection.
- Every measurement is written to all presenters right away as a small chunk (`ResultAccumulator`). Presenters merge or stream the chunks.

### Configuration reference

The options are the second element of the reporter tuple: `['playwright-performance-reporter', options]`. They are typed as `Options` ([`packages/metrics-engine/src/types/options.interfaces.ts`](packages/metrics-engine/src/types/options.interfaces.ts)).

#### `Options`

| Field             | Type                | Required | Default                                                          | Description                                                                                                                                                                                 |
|-------------------|---------------------|----------|------------------------------------------------------------------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `browsers`        | `BrowserOptions`    | yes      | none                                                             | Observers per browser and hook. See below.                                                                                                                                                  |
| `deleteOnFailure` | `boolean`           | yes      | none                                                             | If the Playwright run status is not `passed`, call `delete()` on every presenter. This removes the generated files.                                                                         |
| `presenters`      | `PresenterWriter[]` | no       | one `jsonChunkPresenter` writing `./performance-report-<epochMs>.json` | Output writers. Every chunk is sent to every presenter.                                                                                                                                     |
| `budgets`         | `BudgetOptions`     | no       | none (purely passive)                                            | Performance budgets checked against the final (`onStop`) metrics. A violation fails the run by default, a rule that checked nothing only with `onUnchecked: 'fail'`, and on GitHub Actions both are also written as annotations (`annotate`). See [Budgets](#budgets).                                                           |
| `maxListeners`    | `number`            | no       | Node default (`10`)                                              | Sets `EventEmitter.setMaxListeners()` globally. Raise it if many presenters cause a `MaxListenersExceededWarning`. `0` removes the limit.                                                  |
| `debuggingPort`   | `{perWorker: boolean; base?: number}` | no | one port from `launchOptions.args` | With `perWorker: true`, each test is measured on port `base + parallelIndex` of its worker. `base` defaults to the port in `launchOptions.args`, or `9222`. See [Multiple workers](#multiple-workers). |
| `mode`            | `'port' \| 'fixture'` | no | `'port'` | `fixture`: tests are measured inside their worker by `withPerformance` of `playwright-performance-reporter/worker`, and the reporter only writes the attached measurements. See [Fixture mode](#fixture-mode). |
| `steps`           | `{categories?: StepCategory[]; titlePattern?: string; nested?: boolean}` | no | every `test.step()` | Steps measured by `onTestStep` and sampling. See [Measuring without `test.step()`](#measuring-without-teststep). |
| `metadata`        | `Record<string, string> \| () => Record<string, string>` | no | detected | Information about the run, written to the `metadata` field of every test entry. Merged over the detected values: `ci`, `commit`, `branch`, `ciRunId`, `ciRunUrl` (GitHub Actions, GitLab CI, else git), `platform`, `cpu`, `memory`, `node`. |
| `scoring`         | `{device?: 'mobile' \| 'desktop'} \| false` | no | `{device: 'desktop'}` | Lighthouse-like `performanceScore` of every page at the stop of a test or step. See [Performance score](#performance-score). |
| `snapshots`       | `{enabled?: boolean; maxBytes?: number}` | no | `{enabled: false, maxBytes: 65536}` | Named JSON snapshots that observers record next to their metrics, merged per key over the default. See [Snapshots](#snapshots). |

`defaultOptions` is exported as a ready-made starting point. It runs `allPerformanceMetrics` on `onTest` and samples `usedJsHeapSize` every 1000 ms. It is **not** applied automatically, so you have to pass it yourself: `['playwright-performance-reporter', defaultOptions]`.

#### `browsers`

```ts
type BrowserOptions = {
  [browser in 'chromium' | 'firefox' | 'webkit']?: {
    onTest?: {metrics: MetricObserver[]};       // measured at test begin and end
    onTestStep?: {metrics: MetricObserver[]};   // measured at test.step() begin and end
    sampling?: {
      metrics: Array<{
        samplingTimeoutInMilliseconds: number;  // interval of setInterval()
        metric: MetricObserver;
      }>;
    };
    conditions?: ThrottlingOptions;             // CPU and network throttling, chromium only
  };
};
```

| Key          | When observers run                                                                    | Written to                                                                    |
|--------------|---------------------------------------------------------------------------------------|-------------------------------------------------------------------------------|
| `onTest`     | `onStart` at test begin, `onStop` at test end                                         | `startMetrics` / `stopMetrics` of the `TEST_CASE_PARENT` entry                |
| `onTestStep` | `onStart` at `test.step()` begin, `onStop` at its end. Only steps of category `test.step`, unless [`steps`](#measuring-without-teststep) selects others. | `startMetrics` / `stopMetrics` of the step entry                              |
| `sampling`   | `onSampling` every `samplingTimeoutInMilliseconds`, while a test or step is running   | `samplingMetrics` of the step (or test) that is active at that moment         |

Only `chromium` collects data today. The `firefox` and `webkit` keys are accepted, but those clients return no metrics.

> `onTest` start and stop measurements are often empty. At test begin, the page under test may not exist yet. At test end, it is already closed. For reliable data, use `onTestStep` and `sampling`.

> Observers can keep state between calls. For example, `cpuProfiler` holds a lock and `networkActivity` keeps running counters. Use a **separate instance** for each hook and for each sampling entry, as in [`example/playwright.config.ts`](example/playwright.config.ts).

#### Multiple workers

By default all tests share the browser on the one debugging port of the launch options, so only one worker can run. To measure multiple workers in parallel, give every worker's browser its own port with `perWorkerDebuggingPort` of `playwright-performance-reporter/worker`, and let the reporter connect to the port of the worker that runs a test:

```ts
// tests/fixtures.ts
import {test as base} from '@playwright/test';
import {perWorkerDebuggingPort} from 'playwright-performance-reporter/worker';

// Worker n launches its browser with --remote-debugging-port=9222 + n
export const test = base.extend(perWorkerDebuggingPort({base: 9222}));
```

```ts
// playwright.config.ts
const performanceReporterOptions: Options = {
  deleteOnFailure: false,
  debuggingPort: {perWorker: true, base: 9222},
  browsers: {chromium: {onTestStep: {metrics: [new nativeChromiumObservers.allPerformanceMetrics()]}}},
};

export default defineConfig({
  fullyParallel: true,
  workers: 4,
  reporter: [['playwright-performance-reporter', performanceReporterOptions]],
  projects: [{name: 'chromium', use: {...devices['Desktop Chrome']}}],
});
```

- Specs have to import `test` from the fixtures file, otherwise their browser has no debugging port.
- `base` must be the same in `perWorkerDebuggingPort` and in the reporter. The ports `base` to `base + workers - 1` must be free.
- Each worker keeps its own browser connection, active test and step, and sampling, so measurements of parallel tests don't mix.
- Each shard of `--shard=i/n` runs on its own machine with its own reporter, which reaches only the workers of that machine. Merge the outputs of the shards afterwards with `playwright-performance-reporter merge`, see [Sharding](#sharding).
- A runnable setup is in [`example/playwright.multi-worker.config.ts`](example/playwright.multi-worker.config.ts) (`cd example && pnpm run test:multi-worker`).

#### Fixture mode

The fixture mode needs no debugging port at all. `withPerformance` of `playwright-performance-reporter/worker` wraps the `test` of your specs and measures every test inside its worker on Playwright's own CDP session (`browserContext.newCDPSession(page)`) and attaches the chunks to the test result. The reporter in the test runner reads them in `onTestEnd` and hands them to the presenters and budgets. This works with any amount of workers. Sharded runs go through Playwright's blob reporter instead of the `merge` command of the port mode, see [Sharding](#sharding).

Keep the options in their own module, as the config and `withPerformance` both need them:

```ts
// performance-options.ts
import {nativeChromiumObservers, nativePresenters, type Options} from 'playwright-performance-reporter';

export const performanceOptions: Options = {
  deleteOnFailure: false,
  mode: 'fixture',
  presenters: [new nativePresenters.jsonAggregatePresenter({outputDir: './', outputFile: 'performance.json'})],
  browsers: {chromium: {onTestStep: {metrics: [new nativeChromiumObservers.allPerformanceMetrics()]}}},
};
```

```ts
// tests/fixtures.ts
import {test as base} from '@playwright/test';
import {withPerformance} from 'playwright-performance-reporter/worker';
import {performanceOptions} from '../performance-options';

export const test = withPerformance(base, performanceOptions);
```

```ts
// playwright.config.ts
import {performanceOptions} from './performance-options';

export default defineConfig({
  fullyParallel: true,
  reporter: [['playwright-performance-reporter', performanceOptions]],
  projects: [{name: 'chromium', use: {...devices['Desktop Chrome']}}],
});
```

- Specs import `test` from the fixtures file. Its `test.step()` measures the step, so apply `withPerformance` after all other `extend` calls: a later `extend` creates a new `test.step` without measurement.
- Measurements are awaited: a step starts after its start metrics are taken, and ends after its stop metrics are taken. This removes the drift of the port mode, but adds the measurement time to the test duration.
- Every page of the test's browser context is measured, also pages opened later. `onTest` stop metrics are taken before the context closes, so they contain data, unlike in port mode.
- Only Chromium has CDP sessions. Tests of other browsers run unmeasured.
- Sharding: run the shards with `--reporter=blob`, then `npx playwright merge-reports --config playwright.config.ts ./blob-report`. The blob reports keep the attachments, so the presenters and budgets run once during the merge and write one unsharded run. The merge itself always exits with 0, also on a budget violation (seen with Playwright 1.58.2). The shard records and `playwright-performance-reporter merge` are for the port mode, see [Sharding](#sharding).
- `deleteOnFailure`, budgets and all presenters work as in port mode. The measurements are also visible as an attachment named `playwright-performance-reporter` in Playwright's HTML report.
- `playwright-performance-reporter/fixture` still resolves to `playwright-performance-reporter/worker`, but is deprecated.
- A runnable setup is in [`example/playwright.fixture-mode.config.ts`](example/playwright.fixture-mode.config.ts) (`cd example && pnpm run test:fixture-mode`).

##### Capturing the state at a point

`test.step()` measures a span. To measure the state at one point instead, for example the heap after login against the heap after logout, the tests of `withPerformance` get the test fixture `captureState(name)`:

```ts
import {test, expect} from './fixtures';

test('Open the profile', async ({page, captureState}) => {
  await test.step('Open profile', async () => {
    await page.goto('https://github.com/ntrotner');
    await expect(page).toHaveTitle(/ntrotner/i);
  });

  await captureState('after-profile');
});
```

- Await it. The measurement is not finished before the promise resolves, so without `await` it overlaps the next action of the test.
- The mark is reported as a step named after it: the `onTestStep` observers take their start and stop metrics back to back, so it lasts only as long as the measurement. Read its `stopMetrics` for the state. Observers of a range, like `cpuProfiler`, `longTasks` or `heapGrowth`, cover close to nothing, and sampling usually takes no value within a mark.
- It appears under its name in the JSON aggregate, the chart, the comparison and the Markdown summary, and budgets match it with `namePattern`. Inside a `test.step()` it is nested in it, e.g. `Log in > after-login`.
- Every call is its own entry, also when a test uses a name twice.
- Marks are measured whatever `steps.categories` selects, but `steps.titlePattern` applies to their name, like to a `test.step()`.
- Only the fixture mode with Chromium measures marks. In Firefox and WebKit `captureState` resolves without measuring, and in port mode the reporter doesn't read what it measures.
- Its type is `CaptureState` of `playwright-performance-reporter/worker`.
- The fixture name `captureState` is reserved: `withPerformance` replaces a fixture of that name from an earlier `extend`.

#### API tests and request timing

`requestTiming` measures the requests of a test or step as Playwright sees them: the requests of every page of the context, and the requests of the `request` fixture. Unlike `networkActivity` it doesn't need a page, so it also measures API tests, but only in the [fixture mode](#fixture-mode).

```ts
browsers: {
  chromium: {
    onTestStep: {metrics: [new nativeChromiumObservers.requestTiming({endpoints: [{name: 'search', pattern: '*/api/search*'}]})]},
  },
},
budgets: {rules: [
  {metric: 'requestDuration:search', max: 1000},
  {metric: 'requestFailedCount', max: 0},
]},
```

- Use the `request` fixture of the test returned by `withPerformance`, its requests are recorded. `page.request` and request contexts created with `request.newContext()` are not.
- Durations are in ms. For page requests they come from `request.timing()`. For the API request context they come from `APIResponse.timing()` in newer Playwright versions, or from the wall time around the call.
- Percentiles over few requests are noisy, check `requestCount` next to them.
- `withPerformance` measures the recorded requests on a virtual target of type `playwright`, so they appear as their own entry in the output. Observers declare `capabilities: ['playwright']` to run on it.

#### Measuring without `test.step()`

By default only `test.step()` blocks are measured. `steps` selects other steps that Playwright reports, so existing specs can be measured without changes. For example, every navigation:

```ts
const options: Options = {
  deleteOnFailure: false,
  steps: {categories: ['pw:api'], titlePattern: 'Navigate to *'},
  browsers: {chromium: {onTestStep: {metrics: [new nativeChromiumObservers.navigationTiming(), new nativeChromiumObservers.webVitals()]}}},
};
```

| Field          | Type                | Default         | Description |
|----------------|---------------------|-----------------|-------------|
| `categories`   | `Array<'test.step' \| 'pw:api' \| 'expect' \| 'fixture' \| 'hook'>` | `['test.step']` | Step categories of Playwright. `pw:api` are Playwright API calls, e.g. `Navigate to "/profile"` or `Click getByRole('button')`. |
| `titlePattern` | `string`            | `'*'`           | Glob (`*` and `?`) on the title of the step. |
| `nested`       | `boolean`           | `false`         | Also measure selected steps within a selected step. By default a navigation inside a measured `test.step()` is part of that step and not measured on its own. `test.step()` blocks are always measured, also nested ones. |

- The step name is its title path, e.g. `Open profile > Navigate to "/profile"`, so `namePattern` of budgets matches it.
- Playwright titles of API calls changed between versions, e.g. `page.goto(...)` in older versions and `Navigate to "..."` in newer ones. Check the step titles in Playwright's HTML report or trace when writing `titlePattern`.
- A navigation step ends at the `load` event, which is before the final LCP. Web Vitals at its end show the value at that time. Sampling or a following step catches the final value.
- `pw:api` and `expect` steps are frequent and short. Measure them with light observers, as heavy ones like `cpuProfiler`, `coverage` or `heapDump` slow the test down.
- Invalid categories throw when the reporter is created.
- The [fixture mode](#fixture-mode) only sees `test.step()`, so there `titlePattern` applies and the other categories are ignored with a warning. [`captureState`](#capturing-the-state-at-a-point) marks are measured with any categories, but `titlePattern` applies to them.

#### Repeating for stable numbers

A single execution of a step is a noisy sample. Lab tools like sitespeed.io and WebPageTest run several iterations and report the median. Use Playwright's `repeatEach` for the performance project, and condense the executions:

```ts
const options: Options = {
  deleteOnFailure: false,
  budgets: {rules: [{metric: 'largestContentfulPaint', max: 2500, aggregate: 'median'}]},
  presenters: [new nativePresenters.statisticsPresenter({outputDir: './', outputFile: 'performance-statistics.json'})],
  browsers: {chromium: {onTestStep: {metrics: [new nativeChromiumObservers.webVitals()]}}},
};

export default defineConfig({
  repeatEach: 3,
  reporter: [['playwright-performance-reporter', options]],
});
```

- Every repeat has its own test id in Playwright, but the same name. Repeats are matched by the name of the test and the name and occurrence of the step.
- The test entry records `execution: {repeatEachIndex, retry}`.
- `statisticsPresenter` leaves out retries by default, as a retry is not an independent sample. Budgets with `aggregate` include every execution.
- `comparisonPresenter` merges the repeats of a test into the entry of its first repeat, with the median across the repeats as value and the spread of the repeats as band. Runs without repeats are compared as before.

#### Sampling

Start and stop values alone are inaccurate for long steps. Sampling adds intermediate points:

```ts
import {nativeChromiumObservers, type Options} from 'playwright-performance-reporter';

const options: Options = {
  deleteOnFailure: false,
  browsers: {
    chromium: {
      onTestStep: {
        metrics: [new nativeChromiumObservers.usedJsHeapSize()],
      },
      sampling: {
        metrics: [
          {samplingTimeoutInMilliseconds: 1000, metric: new nativeChromiumObservers.allPerformanceMetrics()},
          {samplingTimeoutInMilliseconds: 1000, metric: new nativeChromiumObservers.networkActivity({includeDetailsInSampling: false, triggerGarbageCollectionOnObserve: false})},
        ],
      },
    },
  },
};
```

#### Conditions

CI runners and laptops are fast, so regressions on mid-range phones and mobile networks stay hidden. `conditions` throttles every page and frame before it's measured:

```ts
const options: Options = {
  deleteOnFailure: false,
  browsers: {
    chromium: {
      conditions: {cpuSlowdown: 4, network: 'slow-4g', disableCache: true},
      onTestStep: {metrics: [new nativeChromiumObservers.allPerformanceMetrics()]},
    },
  },
};
```

| Field          | Type                                    | Description                                                                                                     |
|----------------|-----------------------------------------|-----------------------------------------------------------------------------------------------------------------|
| `cpuSlowdown`  | `number` (at least 1)                   | CPU slowdown factor via `Emulation.setCPUThrottlingRate`. Lighthouse uses `4` for mobile.                       |
| `network`      | preset name or `NetworkProfile`         | Latency and throughput via `Network.emulateNetworkConditions`. Custom profile: `{latencyInMilliseconds, downloadKilobitsPerSecond, uploadKilobitsPerSecond}` (1 kbit = 1024 bit). |
| `disableCache` | `boolean`                               | Disable the HTTP cache via `Network.setCacheDisabled` to measure a cold cache.                                  |

| Preset    | Latency  | Download        | Upload       | Source                                  |
|-----------|----------|-----------------|--------------|-----------------------------------------|
| `slow-3g` | 2000 ms  | 400 kbit/s      | 400 kbit/s   | DevTools network panel                  |
| `fast-3g` | 562.5 ms | 1440 kbit/s     | 675 kbit/s   | DevTools network panel                  |
| `slow-4g` | 562.5 ms | 1474.56 kbit/s  | 675 kbit/s   | Lighthouse mobile (applied throttling)  |
| `fast-4g` | 165 ms   | 8100 kbit/s     | 1350 kbit/s  | DevTools network panel                  |
| `offline` | none     | none            | none         | Requests fail                           |

- Invalid conditions throw when the reporter is created. Conditions for `firefox` or `webkit` are ignored with a warning.
- Throttling is applied when the reporter connects to a target, which is at the first measurement of a test. The first navigation of a test can run unthrottled if it happens before that, e.g. before the first `test.step()`.
- Service workers and other workers are not throttled.
- The applied conditions are written to the `conditions` field of the test entry (`TEST_CASE_PARENT`). `comparisonPresenter` only compares runs measured under the same conditions and lists the others in `excludedRuns`.

#### Performance score

The reporter condenses the Web Vitals and the Total Blocking Time of every page into a Lighthouse-like score from 0 to 100, with the curves and weights of Lighthouse 10 to 12. It's written as an extra `stopMetrics` entry of the page with `performanceScore` and `performanceScoreMissing`. It works like any other metric, e.g. in a budget:

```ts
budgets: {rules: [{metric: 'performanceScore', min: 80, namePattern: '*checkout*'}]},
scoring: {device: 'mobile'},
```

| Metric | Observer | Weight |
|---|---|---|
| `totalBlockingTime` | `longTasks` | 30 % |
| `largestContentfulPaint` | `webVitals` | 25 % |
| `cumulativeLayoutShift` | `webVitals` | 25 % |
| `firstContentfulPaint` | `webVitals` | 10 % |
| Speed Index | not measured | 10 % |

- It's not a Lighthouse audit. It's computed from the measurements of the real, possibly logged in, page in your test. Values differ from Lighthouse, as the page state, throttling and timing differ.
- Missing metrics are listed in `performanceScoreMissing`, and their weight is distributed over the measured ones. Speed Index is always missing.
- A score needs LCP or FCP, and at least two metrics. Paints of `0` count as not measured, e.g. right after a navigation.
- `device` selects the curves. `mobile` expects slower values, so use it together with [`conditions`](#conditions) throttling, if available, to compare with Lighthouse mobile.
- `comparisonPresenter` treats a lower score as regression.

#### Budgets
Budgets turn measured metrics into a pass/fail gate. Each rule is checked against the final (`onStop`) metrics
of every test and step. By default, a violation sets the status of the run to `failed`, so Playwright exits with a non-zero code.

```ts
const PlaywrightPerformanceReporterOptions: Options = {
  ...
  budgets: {
    onViolation: 'fail', // default, use 'warn' to only log violations
    onUnchecked: 'warn', // default, use 'fail' to also fail the run if a rule checked nothing
    annotate: 'auto', // default, use false to write no GitHub Actions annotations
    rules: [
      {metric: 'largestContentfulPaint', max: 2500},
      {metric: 'totalNetworkDuration', max: 3000},
      {metric: 'JSHeapUsedSize', max: 120 * 1024 * 1024},
      // At most 60% of the shipped JS left unused, needs the coverage observer
      {metric: 'jsUnusedPercent', max: 60},
      // Scope a rule with a glob (`*` and `?`) on the test or step name
      {metric: 'cumulativeLayoutShift', max: 0.1, namePattern: '*checkout*'},
    ],
  },
}
```

- `metric`: key of the metric as written in `stopMetrics[].metric`
- `max` / `min`: fail if any matching value is above / below the bound (at least one is required)
- `aggregate`: `each` (default) checks every execution. `median`, `mean`, `min`, `max` or a percentile from `p0` to `p100`, e.g. `p75`, `p90` or `p99.9`, first condense the values of all executions of the same test or step, e.g. of `repeatEach`, so a single noisy execution doesn't fail the run. Percentiles are interpolated between the closest values. See [Repeating for stable numbers](#repeating-for-stable-numbers)
- `namePattern`: glob matched against the name of the test or step (default `*`). A test is named by its title path, e.g. `" > chromium > profile.spec.ts > Profile"`, a step only by its title, e.g. `"Open profile"`

A violation is logged as `Budget violation: metric "largestContentfulPaint" = 3120.5 > 2500 (ms) (test: "...")`.
Invalid rules throw when the reporter is created. A rule that checked nothing, e.g. as the observer
emitting its metric is not registered in `onTest` or `onTestStep`, logs a warning or fails the run, see [Unchecked rules](#unchecked-rules). Sampling metrics are not evaluated.
Every retry is evaluated as well, and with `deleteOnFailure: true` a violation deletes the report like any other failure.
A runnable failing budget is in [`example/playwright.budget-failure.config.ts`](example/playwright.budget-failure.config.ts) with the options in [`example/performance-options.budget-failure.ts`](example/performance-options.budget-failure.ts) (`cd example && pnpm run test:budget-failure`): its test passes, but `JSHeapUsedSize` above 1 byte fails the run, and so does a [relative budget](#relative-budgets) against three past runs committed to the repository.

##### Relative budgets

A rule with `relative` instead of `max`/`min` is checked against the baseline of previous runs, so a regression fails relative to the history of the project instead of a fixed number. The baseline comes from the compact history of [`comparisonPresenter`](#comparisonpresenter), which has to be one of the `presenters`.

```ts
budgets: {
  rules: [
    // Fail if LCP of any test or step is more than 10% above its baseline
    {metric: 'largestContentfulPaint', relative: {max: 0.1}},
    // Fail if the median score of a test drops more than 5% below the baseline, while keeping a fixed floor as a separate rule
    {metric: 'performanceScore', relative: {min: 0.05}, aggregate: 'median', namePattern: '*checkout*'},
    {metric: 'performanceScore', min: 80, namePattern: '*checkout*'},
  ],
},
```

- `relative.max` / `relative.min`: allowed difference above / below the baseline, as a finite, non-negative fraction like `relativeThreshold` of the comparison (`0.1` = 10%). At least one is required. Static `max`/`min` and `relative` are separate rules; combining them in one rule is a type error and throws at runtime.
- The limit is `baseline × (1 + relative.max)` or `baseline × (1 − relative.min)`, in the unit of the metric.
- The baseline is the median of the previous runs in `historyDir` that were measured under the same [conditions](#conditions) as the current run, using the latest `baselineWindow` (default 20) runs that have a value. With fewer than `minBaselineRuns` (default 3) such runs there is no baseline. Every previous run counts, including runs whose budgets failed, so a regression that stays becomes the new baseline over time. The current run is never part of its own baseline, and `requiredMetrics` of the comparison don't apply to budgets.
- Like-for-like values: every run contributes one value per checked item, from the same final (`onStop`) values the rule checks. With `aggregate: 'each'` every test or step has its own baseline, matched across runs by its test and step name, and several values of it within a run, e.g. repeats, are condensed to their median first. Other aggregates condense all matching values of a run with the aggregate of the rule into one baseline for the whole rule.
- Without a baseline, the rule, or with `aggregate: 'each'` only the test or step without one, is skipped. A skip never fails or warns the run, but it's logged as `Budget rule skipped: ...` with the conditions, the usable runs and the required minimum, and listed under *Skipped budget rules* of [`markdownSummaryPresenter`](#markdownsummarypresenter). Without `comparisonPresenter` every relative rule is skipped.
- A baseline of `0` is a valid baseline with a limit of `0`: a `max` rule fails any positive value, a `min` rule any negative value. The percentage change is reported as undefined.

A relative violation shows the baseline and the allowed difference, e.g. `Budget violation: metric "largestContentfulPaint" = 2400 > 2200 (ms) (baseline 2000 + 10% allowed, change +20%, median of 20 run(s) under "unthrottled") (test: "Open profile")`. Presenters receive the full details in `relative` of `BudgetViolation`.

The first runs with `comparisonPresenter` start an empty compact history, so relative rules are skipped until `minBaselineRuns` runs exist. History of earlier versions can't provide a baseline, see [History](#history).

To compare against a fixed baseline instead of a history that moves along, commit the compact records of past runs and copy them into a fresh `historyDir` before every run, e.g. in a `globalSetup`, so no later run becomes part of the baseline. [`example/playwright.budget-failure.config.ts`](example/playwright.budget-failure.config.ts) does this with three runs in `example/tests-budget-failure/performance-baseline/`.

Values are compared in the native unit of the metric:

| Metric | Unit |
|---|---|
| `largestContentfulPaint`, `firstContentfulPaint`, `interactionToNextPaint`, `totalNetworkDuration` | milliseconds |
| `cumulativeLayoutShift` | score |
| `*Size`, `*Bytes`, e.g. `JSHeapUsedSize`, `usedJsHeapSize`, `totalNetworkTransferSize` | bytes |
| Other `*Duration` / `*Time` of `allPerformanceMetrics`, e.g. `ScriptDuration`, `TaskDuration` | seconds |
| Everything else, e.g. `Nodes`, `totalNetworkRequests` | count |

##### Unchecked rules

A rule can pass because it checked nothing, e.g. after a step was renamed, a metric misspelled or an observer removed. The reporter compares every rule with the executions of the run and reports what it did not check, one line per rule in the log, as [annotations](#annotations-on-github-actions) and under *Unchecked budget rules* of [`markdownSummaryPresenter`](#markdownsummarypresenter). An execution is one finished measurement of a test or step; repeats and retries count separately.

- **Unchecked**: no execution has a value for the rule. The message says why:

  | Message ends with | Reason | Usual cause |
  |---|---|---|
  | `no measured test or step matched the pattern` | `no-match` | A renamed test or step, a wrong `namePattern`, a test that did not run |
  | `the matching tests and steps never measured it` | `never-measured` | A misspelled metric, an observer missing in `onTest` or `onTestStep` |
  | `every measured value was non-numeric` | `non-numeric` | A metric that is a string, `NaN` or infinite |

- **Partly unchecked**: the same test or step has a value in some executions and none in others. The message counts the executions of the affected tests and steps and names at most three of them.

```text
Budget rule unchecked: metric "largestContentfulPaint" of tests matching "*": the matching tests and steps never measured it
Budget rule partly unchecked: metric "largestContentfulPaint" p75 of tests matching "Open*": 1 of 2 execution(s) without a value (tests: "Profile > Open profile")
```

`onUnchecked` decides what an unchecked rule does to the run, independent of `onViolation`:

- `'warn'` (default) only reports it, the result of the run stays the same.
- `'fail'` also sets the status of the run to `failed`, and the log line and the annotation are errors. A partly unchecked rule never fails the run. A relative rule that only lacks a baseline is skipped, not unchecked, and doesn't fail it either.

What to know before setting `'fail'`:

- **Filtered runs can fail.** With `--grep`, `--project` or a single file, the rules of the tests left out are unchecked. Set `onUnchecked` to `'warn'` for such runs. A run in which no test ended, e.g. with `--list`, reports the rules but doesn't fail.
- **Shards never fail on it.** A run with `--shard`, also `--shard=1/1`, only warns, as another shard may check the rule. In port mode, evaluate the whole run with [`mergeShards()`](#sharding): it logs, annotates and returns the unchecked rules and fails nothing itself, whatever `onUnchecked` says. With `allowPartial`, the rules of the missing shards can be unchecked. The `merge` command has no budgets.
- **Playwright's `merge-reports` exits with 0.** In fixture mode the budgets are evaluated once during `npx playwright merge-reports`, which logs violations and unchecked rules as errors but ignores the status a reporter sets (seen with Playwright 1.58.2). Read the log or the Markdown summary there.

What is not reported:

- A test or step that never has the metric while others matching the rule do, as `*` also matches steps that legitimately never measure it. This includes a metric lost in the only execution of a test or step: with a broad pattern such as `*` and without repeats or retries, it is not reported. Write one rule with an exact `namePattern` for every test or step that has to be checked.
- Executions that never stopped, e.g. of a step cut off by a crash, and tests without a connected browser: they are not counted.
- In the merged run of `mergeShards()`, the retries of a test count as one execution of the test, and a sampled step whose final measurement returned nothing is not counted.

[`example/playwright.budget-unchecked.config.ts`](example/playwright.budget-unchecked.config.ts) always fails on an unchecked rule, [`example/playwright.budget-partial.config.ts`](example/playwright.budget-partial.config.ts) reports a partly unchecked one and passes.

##### Annotations on GitHub Actions

On GitHub Actions, budget violations, skipped and [unchecked](#unchecked-rules) rules also show up as annotations of the run, next to Playwright's own failures. With `annotate: 'auto'` (the default), the reporter writes them when the environment variable `GITHUB_ACTIONS` is exactly `'true'`, which GitHub Actions sets on every run. `annotate: false` turns them off. Outside GitHub Actions nothing changes.

At the end of the run, after the log lines of the budgets, the reporter prints one workflow command per violation, skipped rule and unchecked rule to stdout, in this order, without the log prefix. The message is the text of the log line:

| Event | Workflow command |
|---|---|
| Violation, `onViolation: 'fail'` (default) | `::error title=Budget violation::<message>` |
| Violation, `onViolation: 'warn'` | `::warning title=Budget violation::<message>` |
| Skipped rule | `::notice title=Budget skipped::<message>` |
| Unchecked rule, `onUnchecked: 'warn'` (default) or a run it can't fail, e.g. a shard | `::notice title=Budget not checked::<message>` |
| Unchecked rule, `onUnchecked: 'fail'` | `::error title=Budget not checked::<message>` |
| Partly unchecked rule | `::notice title=Budget not checked::<message>` |

```text
::error title=Budget violation::Budget violation: metric "JSHeapUsedSize" = 9437184 > 1 (bytes) (test: "Render the page")
```

- The message escapes `%` as `%25`, a carriage return as `%0D` and a line feed as `%0A`, in that order, so a test name with a line break can't start a second command. In the log, a relative violation therefore reads `50%25 allowed`, and GitHub shows `50% allowed`. The title additionally escapes `:` as `%3A` and `,` as `%2C`; a `:` in the message stays as it is.
- Annotations don't change the result of the run, the log lines or the Markdown summary. Without budgets, without violations, skipped and unchecked rules, or when the evaluation fails, no annotation is written.
- GitHub shows at most 10 annotations of each level per step and 50 per job, and drops the rest without a notice (limits as documented in the [problem matchers of actions/toolkit](https://github.com/actions/toolkit/blob/main/docs/problem-matchers.md#limitations), not in GitHub's own docs). The log lines and [`markdownSummaryPresenter`](#markdownsummarypresenter) remain the full record.
- Budgets are evaluated once after all tests, so the annotations belong to the run, not to a file or line of a spec.

### Chromium observers

The observers are available as `nativeChromiumObservers.<name>`. Each one is a class, so create instances with `new`. The sources are in [`packages/metrics-engine/src/browsers/chromium/observers/`](packages/metrics-engine/src/browsers/chromium/observers/).

| Observer                | Measures                                                                                                                                         | Output keys in `metric`                                                                                                                                                                                                                                                                                       | Units                                                                                                                                         | Hooks with data                       | Constructor options                                                                  |
|-------------------------|--------------------------------------------------------------------------------------------------------------------------------------------------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|-----------------------------------------------------------------------------------------------------------------------------------------------|---------------------------------------|--------------------------------------------------------------------------------------|
| `allPerformanceMetrics` | All counters of CDP [`Performance.getMetrics`](https://chromedevtools.github.io/devtools-protocol/tot/Performance/#method-getMetrics)            | `Timestamp`, `Documents`, `Frames`, `JSEventListeners`, `LayoutObjects`, `Nodes`, `Resources`, `LayoutCount`, `RecalcStyleCount`, `LayoutDuration`, `RecalcStyleDuration`, `ScriptDuration`, `V8CompileDuration`, `TaskDuration`, `TaskOtherDuration`, `ThreadTime`, `ProcessTime`, `JSHeapUsedSize`, `JSHeapTotalSize`, `DomContentLoaded`, `NavigationStart`, … (whatever Chromium reports) | Counts. `*Duration`/`*Time`: **seconds**. `JSHeap*`: bytes. `Timestamp`, `DomContentLoaded`, `NavigationStart`: monotonic seconds | start, sampling, stop                 | `ObserverOptions`                                                                    |
| `usedJsHeapSize`        | Used JS heap (`JSHeapUsedSize`)                                                                                                                  | `usedJsHeapSize`                                                                                                                                                                                                                                                                                              | bytes                                                                                                                                         | start, sampling, stop                 | `ObserverOptions`                                                                    |
| `totalJsHeapSize`       | Total JS heap (`JSHeapTotalSize`)                                                                                                                | `totalJsHeapSize`                                                                                                                                                                                                                                                                                             | bytes                                                                                                                                         | start, sampling, stop                 | `ObserverOptions`                                                                    |
| `cpuProfiler`           | V8 CPU profile between start and stop, summarized by category                                                                                    | `cpuProfileDuration`, `cpuProfileSampleCount`, `cpuProfileActiveTime`, `cpuProfileScriptTime`, `cpuProfileGarbageCollectorTime`, `cpuProfileProgramTime`, `cpuProfileIdleTime`                                                                                                                              | ms (`cpuProfileSampleCount`: count)                                                                                                           | stop (start begins profiling)         | `{samplingIntervalInMicroseconds?: number /* 1000 */, triggerGarbageCollectionOnObserve?: boolean /* true */}` |
| `coverage`              | Unused JS and CSS between start and stop, from V8's precise coverage (`Profiler.startPreciseCoverage`) and Chromium's CSS rule usage (`CSS.startRuleUsageTracking`) against the text of the page's stylesheets (`CSS.getStyleSheetText`). Opt-in | `jsTotalBytes`, `jsUsedBytes`, `jsUnusedBytes`, `jsUnusedPercent`, `cssTotalBytes`, `cssUsedBytes`, `cssUnusedBytes`, `cssUnusedPercent`. `js: false` or `css: false` writes no keys of that side | UTF-16 characters despite the `Bytes` in the name, percent 0 to 100 with two decimals (`0` when the total is `0`) | stop (start begins coverage) | `{js?: boolean /* true */, css?: boolean /* true */, detailed?: boolean /* false, block instead of function coverage */, triggerGarbageCollectionOnObserve?: boolean /* false */}` |
| `webVitals`             | Web Vitals from a persistent in-page `PerformanceObserver`                                                                                       | `largestContentfulPaint`, `firstContentfulPaint`, `cumulativeLayoutShift`, `interactionToNextPaint`. With `attribution`: `lcpElement`, `lcpUrl`, `lcpRenderDelay`, `lcpSize`, `clsLargestShiftSource`, `clsLargestShiftValue`, `inpTarget`, `inpEventType`, `inpInputDelay`, `inpProcessingDuration`, `inpPresentationDelay` | ms since the page's time origin, CLS is a unitless score. LCP and FCP are left out until the browser recorded them. Attribution: selectors and url are strings, `lcpSize` in pixels, `clsLargestShiftValue` a score, the rest ms | start, sampling, stop                 | `{attribution?: boolean /* false */}` |
| `longTasks`             | Main-thread [long tasks](https://developer.mozilla.org/en-US/docs/Web/API/PerformanceLongTaskTiming) (> 50 ms) from an in-page `PerformanceObserver`, since the latest `onStart` | `longTaskCount`, `totalLongTasksDuration`, `totalBlockingTime` (sum of `max(0, duration - 50)`), `maxLongTaskDuration` | count, ms | start (always `0`), sampling, stop | none |
| `longAnimationFrames`   | [Long animation frames](https://developer.chrome.com/docs/web-platform/long-animation-frames) (frames > 50 ms) and the scripts that ran in them, from an in-page `PerformanceObserver`, since the latest `onStart` | `loafSupported`, `loafCount`, `totalLoafDuration`, `totalLoafBlockingDuration`, `maxLoafDuration`, `totalForcedStyleAndLayoutDuration`, `loafTopScripts` (JSON string of `[{sourceURL, sourceFunctionName, invoker, invokerType, duration, forcedStyleAndLayoutDuration, count}]`, ranked by duration), `loafFrames` (JSON string, with `includeFrames`) | count, ms, `loafSupported` is `1` or `0` | start (always `0`), sampling, stop | `{topScripts?: number /* 5 */, includeFrames?: boolean /* false */}` |
| `userTiming`            | Marks and measures of the [User Timing API](https://developer.mozilla.org/en-US/docs/Web/API/Performance/measure) and [element timings](https://developer.mozilla.org/en-US/docs/Web/API/PerformanceElementTiming) (`elementtiming` attribute) of the page since the latest `onStart` | `userTiming:measure:<name>` (duration), `userTiming:mark:<name>` (start time), `userTiming:element:<identifier>` (render time), `userTimingMarkCount`, `userTimingMeasureCount`, `userTimingElementCount`, `userTimingDroppedNames` | ms, counts | start, sampling, stop | `{namePattern?: string /* '*' */, entryTypes?: Array<'mark' \| 'measure' \| 'element'> /* all */, prefix?: string /* 'userTiming' */, maxNames?: number /* 50 */}` |
| `appState`              | Application state (a store, feature flags) returned by a JavaScript `expression` evaluated in the page via `Runtime.evaluate`, flattened to leaf paths. Compared against a committed baseline by [`stateComparisonPresenter`](#statecomparisonpresenter) | `appState:<path>`, e.g. `appState:features.newCheckout`, `appState:items.0.id` | strings | stop | `{expression?: string /* none, nothing is captured */, prefix?: string /* 'appState' */, maxPaths?: number /* 200 */, maxDepth?: number /* 8 */}` |
| `storeActions`          | Actions a store sends to the [Redux DevTools extension](https://github.com/reduxjs/redux-devtools) API (`window.__REDUX_DEVTOOLS_EXTENSION__.connect()`) since the latest `onStart`, through a shim that stands in for the extension. Only the action types and an md5 digest of the payloads leave the page, never the state | `storeActions:count` (all actions), `storeActions:count:<type>` (per action type), `storeActions:sequence` (string: the action types in order, joined by `,`), `storeActions:payloadDigest` (string: md5 over the types and payloads in order, without `payload: 'none'`), `storeActions:dropped` (actions left out of the sequence or the counts by `maxActions`, `maxTypes` or the page buffer) | counts, strings | start (zeros), sampling, stop | `{ignoreTypes?: string[] /* [] */, payload?: 'hash' \| 'none' /* 'hash' */, maxActions?: number /* 200 */, maxTypes?: number /* 50 */}` |
| `navigationTiming`      | [Navigation Timing](https://developer.mozilla.org/en-US/docs/Web/API/PerformanceNavigationTiming) of the current document via `Runtime.evaluate` | `timeToFirstByte`, `redirectTime`, `dnsLookupTime`, `tcpConnectTime`, `tlsTime`, `requestTime` (server response time), `responseTime` (download), `domContentLoadedTime`, `domCompleteTime`, `loadEventTime`, `nextHopProtocol`, `navigationTransferSize`, `navigationEncodedBodySize`, `navigationDecodedBodySize` | ms (`timeToFirstByte` and load milestones since the navigation start), sizes in bytes, `nextHopProtocol` is a string | start, sampling, stop | `{includeSizes?: boolean /* true */, includeLoadMilestones?: boolean /* true */}`: `false` drops the size/protocol keys or the load milestone keys |
| `networkActivity`       | Requests seen via the CDP `Network` domain, counted from the first time this instance observed a target                                          | `totalNetworkRequests`, `totalNetworkTransferSize`, `totalNetworkDuration`, `networkActivities` (array of `{requestId, url, method, status?, transferSize?, duration?, timestamp}`), `totalNetworkThirdPartyRequests`, `totalNetworkThirdPartyTransferSize`, per resource type `totalNetwork<Type>Requests` and `totalNetwork<Type>TransferSize` (`Document`, `Script`, `Stylesheet`, `Image`, `Font`, `XHR`, `Fetch`, `Media`, `Other`, once seen), `harFile` (with `har`, stop only) | count, bytes (encoded), ms (sum of request durations)                                                                                         | start, sampling, stop                 | `{includeDetailsInSampling?: boolean /* false */, har?: {outputDir: string; filePrefix?: string /* 'network' */; urlFilter?: string \| RegExp}, firstPartyHosts?: string[], triggerGarbageCollectionOnObserve?: boolean /* ignored */}`: if `includeDetailsInSampling` is `false`, `networkActivities` is `[]` while sampling |
| `eventLog`              | The ordered console messages, uncaught errors, main frame navigations and requests of a start/stop window, via the CDP `Runtime`, `Page` and `Network` domains, as `{kind, text}` entries without timestamps or ids | `totalEventLogEvents`, `totalConsoleErrors` (console type `error` only), `totalPageErrors`, `totalNavigations`, `eventLogSignature` (md5 of the sequence, stop only), `eventLogFile` (with `outputDir` and at least one event, stop only) | count, md5 hex | start, sampling, stop | `{kinds?: ('console' \| 'error' \| 'navigation' \| 'request')[] /* all four */, urlFilter?: string \| RegExp, normalize?: {pattern: string \| RegExp; replacement: string}[], maxEvents?: number /* 1000 */, outputDir?: string, filePrefix?: string /* 'eventLog' */, triggerGarbageCollectionOnObserve?: boolean /* ignored */}`: `urlFilter` applies to requests and navigations only |
| `requestTiming`         | Requests of the pages and of the `request` fixture (API request context) since the latest `onStart`, as recorded by Playwright. Fixture mode only, also tests without a page | `requestCount`, `requestFailedCount`, `requestDurationP50`, `requestDurationP95`, `requestDurationMax`, `requestTtfbP95` (if known), `apiRequestCount`, `apiRequestDurationP95`, `requestDuration:<endpoint>` (p95), `slowestRequests` (JSON string of `[{url, method, status, resourceType, duration}]`) | ms, counts | start (zeros), sampling, stop | `{endpoints?: Array<{name: string; pattern: string}>, topSlowest?: number /* 5 */}` |
| `resourceTiming`        | [Resource Timing](https://developer.mozilla.org/en-US/docs/Web/API/PerformanceResourceTiming) of every subresource of the page via `Runtime.evaluate` | `totalResources`, `totalTransferSize`, `totalEncodedBodySize`, `totalDecodedBodySize`, `totalDnsTime`, `totalTcpTime`, `totalTlsTime`, `totalRequestTime` (time to first byte), `totalResponseTime` (download), `totalRedirectTime`, `totalBlockedTime` (queueing before the fetch), `cacheHits`, `timingHiddenResources`, `resourceTimings` (array of `{name, initiatorType, nextHopProtocol, transferSize, encodedBodySize, decodedBodySize, dnsTime, tcpTime, tlsTime, requestTime, responseTime, redirectTime, blockedTime, cached, timingHidden}`) | ms, sizes in bytes, counts | start, sampling, stop | `{includeDetails?: boolean /* true */, bufferSize?: number /* 500 */}`: `includeDetails: false` omits `resourceTimings` (recommended for sampling). `bufferSize` is passed to `performance.setResourceTimingBufferSize()` |
| `heapDump`              | Full heap snapshot (`HeapProfiler.takeHeapSnapshot`)                                                                                             | `heap`                                                                                                                                                                                                                                                                                                        | string (`.heapsnapshot` JSON). **Very large**                                                                                                 | start, sampling, stop                 | `ObserverOptions`                                                                    |
| `heapProfilerSampling`  | Sampling heap profile between start and stop                                                                                                     | `heapProfilerSampling`                                                                                                                                                                                                                                                                                        | string (JSON of `HeapProfiler.SamplingHeapProfile`)                                                                                           | stop (start begins sampling)          | `ObserverOptions`                                                                    |
| `heapObjectsTracking`   | Allocation tracking between start and stop (`HeapProfiler.startTrackingHeapObjects`)                                                            | `heapObjectsTracking`                                                                                                                                                                                                                                                                                         | string (heap snapshot chunks). **Very large**                                                                                                 | stop (start begins tracking)          | `ObserverOptions`                                                                    |
| `traceCapture`          | Chrome trace between start and stop (`Tracing.start` / `Tracing.end`), written to a file per step and target. Load it in DevTools: Performance panel, "Load profile" | `traceFile` (path), `traceSizeBytes`, `traceDataLoss` (`1` if Chrome dropped events because its buffer was full) | string, bytes, count | stop (start begins tracing) | `{outputDir?: string /* './traces' */, filePrefix?: string /* 'trace' */, categories?: string[] /* DevTools Performance panel categories */, screenshots?: boolean /* false */, compress?: boolean /* true, gzip */, startTimeoutInMilliseconds?: number /* 5000 */, triggerGarbageCollectionOnObserve?: boolean /* false */}` |
| `heapGrowth`            | Memory kept alive between start and stop, each after a forced garbage collection | `heapGrowthBytes`, `nodeGrowth`, `listenerGrowth`, `documentGrowth`, `heapGrowthPerSecond` | bytes, counts | stop (start records the baseline) | none |
| `heapDiff`              | Objects added between heap snapshots of start and stop, after garbage collection, grouped by class | `heapDiffAddedObjects`, `heapDiffAddedBytes`, `heapDiffDetachedNodes`, `heapDiffTopClasses` (JSON string of `[{name, count, selfSize}]`), `heapDiffFile` (with `writeSnapshots`) | counts, bytes | stop (start takes the first snapshot) | `{topClasses?: number /* 20 */, writeSnapshots?: boolean /* false */, outputDir?: string /* './heap' */}` |

`ObserverOptions` is `{triggerGarbageCollectionOnObserve: boolean}`. The whole argument is optional, but if you pass an object, the field is required. When it is `true`, the `heapGarbageCollectorPlugin` (`HeapProfiler.collectGarbage`) runs before every measurement. This makes heap values comparable. The option defaults to off, except for `cpuProfiler`, where it defaults to `true`. `networkActivity` accepts the field, but ignores it.

Usage:

```ts
new nativeChromiumObservers.allPerformanceMetrics({triggerGarbageCollectionOnObserve: true});
new nativeChromiumObservers.cpuProfiler({samplingIntervalInMicroseconds: 500, triggerGarbageCollectionOnObserve: false});
new nativeChromiumObservers.networkActivity({includeDetailsInSampling: true, har: {outputDir: './har'}, firstPartyHosts: ['example.com', '*.example.com']});
new nativeChromiumObservers.eventLog({outputDir: './event-logs', urlFilter: '*://example.com/*', normalize: [{pattern: /\d{13}/, replacement: '<time>'}]});
new nativeChromiumObservers.webVitals({attribution: true});
new nativeChromiumObservers.navigationTiming({includeSizes: false});
new nativeChromiumObservers.resourceTiming({includeDetails: false, bufferSize: 1000});
new nativeChromiumObservers.longTasks();
new nativeChromiumObservers.traceCapture({outputDir: './traces', screenshots: true});
new nativeChromiumObservers.longAnimationFrames({topScripts: 10});
new nativeChromiumObservers.userTiming({namePattern: 'app:*', entryTypes: ['measure', 'element']});
new nativeChromiumObservers.appState({expression: 'window.__store.getState()', maxPaths: 100});
new nativeChromiumObservers.storeActions({ignoreTypes: ['@ngrx/router-store/*'], payload: 'hash'});
new nativeChromiumObservers.heapGrowth();
new nativeChromiumObservers.heapDiff({topClasses: 10});
new nativeChromiumObservers.coverage({css: false, detailed: true});
```

Notes:

- `cpuProfiler`, `coverage`, `heapProfilerSampling`, `heapObjectsTracking` and `traceCapture` measure a time range. Register them in `onTest` or `onTestStep`, **not** in `sampling`, because their `onSampling` does nothing. Register `cpuProfiler` in only one hook. The profiler is started and stopped per target, so profiling from both hooks at once interferes.
- `coverage` reports how much of the shipped code a test or step never ran, e.g. with `new nativeChromiumObservers.coverage()` in `browsers.chromium.onTestStep.metrics`, and a budget like `{metric: 'jsUnusedPercent', max: 60}`. It has no per-file breakdown; the Coverage panel of DevTools shows which file and line. Its limits:
  - Only the scripts and stylesheets alive at stop count. A navigation within the step drops the coverage of the previous document; there are no deltas per navigation.
  - JS: the total is the source length of every script V8 covered, read with `Debugger.getScriptSource` at stop, including inline scripts and scripts without a URL such as Playwright's own init scripts. Scripts whose URL starts with `extension:`, `chrome-extension:` or `about:` are skipped, as is a script whose source cannot be read.
  - CSS: Chromium reports only the rules it matched, so a total of the rule ranges would always equal the used side. The total therefore is the text length of the page's own stylesheets (origin `regular`, read with `CSS.getStyleSheetText`) that the page added since the observer's first start on it, minus the removed ones; a stylesheet without a matched rule counts as unused as a whole. `cssUnusedPercent` is the share of stylesheet text outside the matched rules, comments and whitespace included. A stylesheet that loaded before the first start on the page has no text in Chromium and counts on neither side, neither in `cssTotalBytes` nor in `cssUsedBytes`, as does a stylesheet whose text cannot be read, so start the step before the page loads its CSS. In port mode the reporter starts a step a moment after it begins, which is why the coverage step of the example waits before it loads its page.
  - Units are UTF-16 characters, the unit of V8's and Chromium's offsets, not bytes on the wire: compare them with `totalNetworkScriptTransferSize` only roughly.
  - Precise coverage disables some V8 optimizations and CSS tracking slows style recalculation, so steps take longer: the live GitHub test of the example raises its timeout for it. `detailed: true` (block coverage) costs more. Use it to diagnose rather than in every CI run.
  - Keep one `coverage` instance per hook, in `onTest` or `onTestStep`, not in `sampling`: taking the coverage resets its counters, so `onSampling` does nothing, and a second start while one runs throws `CoverageObserver.onStart command failed: Start already running`.
  - It runs together with `cpuProfiler`: it never sends `Profiler.disable`, the only call where V8 couples the CPU profiler and precise coverage, and in the example both write their values in the same step. If either reports nothing in your setup, measure them in separate steps.
  - Chromium only. It is tested in port mode; the [fixture mode](#fixture-mode) is unverified for it.
- `webVitals` with `attribution: true` adds what caused the values: the element and image url of the largest contentful paint, the element that moved in the largest layout shift, and the target, event and phases (input delay, processing, presentation delay) of the slowest interaction. Elements are described by a short selector of tag, id and up to two classes, e.g. `img#hero.banner`, and are empty if the element was removed or is in a cross-origin frame. `comparisonPresenter` shows the attribution of the current run below the chart of a step, and compares the numeric attribution keys like the Web Vitals.
- `networkActivity` with `har` writes the requests of each target between `onStart` and `onStop` into a [HAR 1.2](http://www.softwareishard.com/blog/har-12-spec/) file, e.g. one per step in `onTestStep`. The file can be imported in the Network panel of Chrome DevTools and in HAR viewers. Redirects are separate entries. Request headers are included, bodies are not. `waterfallPresenter` renders the HAR files.
- A request is third party if its site differs from the site of the document that started it. The site is approximated as the last two labels of the host, or three for hosts like `shop.co.uk`. CDNs of the same company count as third party, e.g. `githubassets.com` for `github.com`. Set `firstPartyHosts` to decide by host instead. The breakdown and third party keys count since the first measurement of a target, like `totalNetworkRequests`, so budgets on them apply to the stop of a step.
- `networkActivity` subscribes every new target and test. Requests that start before its first measurement of a target are not seen, e.g. the navigation right at the start of a step in port mode.
- `eventLog` records the order of the events of a window, so a request that moved ahead of a navigation or a new console error shows up in the [comparison](#sequence-changes) under *Sequence changes*, even when every count stays the same. Its entries are `{kind, text}`: `console` is `<type>:<arguments joined by spaces>`, `error` the first line of the exception's description, `navigation` the URL of the main frame and `request` `<METHOD> <URL>`, both URLs without query and hash. Whitespace collapses, the `normalize` rules run in order, then the text is cut to 200 characters, `...` included. `eventLogSignature` is the md5 of the sequence, the same for the same sequence and different for a changed order, also for an empty window. Only Chromium is supported.
- `eventLog` keeps the order in which the events arrive. Chromium documents no order across the `Runtime`, `Page` and `Network` domains, so the order of events of different kinds that happen at about the same time is best effort; the order within one kind is reliable. Use `kinds` to record only one kind if the signature changes between identical runs.
- `eventLog` signatures are only stable if the text is: remove timestamps, ids and random values from console text and URLs with `normalize` (a string pattern or a RegExp, every match is replaced), and leave out third party requests such as ads and analytics with `urlFilter` (a glob with `*` and `?`, or a RegExp, matched against the full URL). The rules are compiled once when the observer is created, so an invalid pattern fails at configuration time; a pattern with catastrophic backtracking slows every event down.
- `eventLog` keeps the first `maxEvents` (1000) entries of a window, its signature and file cover only them and one warning is logged when a window overflows; the `total*` counters keep counting. In port mode, the reporter does not wait for the observers at the end of a step, so the last events of a step can be cut off, and events before the first measurement of a target, e.g. the navigation at the start of the first step, are not seen. The [fixture mode](#fixture-mode) awaits every measurement.
- `eventLog` writes the file `<filePrefix>-<ISO time>-<counter>.json`, a JSON list of the `{kind, text}` entries of a window, only with `outputDir`, because console messages, errors and URLs can hold tokens or personal data. The file holds the normalised and truncated text only; still, keep it out of public artifacts, or remove secrets with `normalize`.
- `navigationTiming` describes the latest navigation, so a step without navigation reports the previous document. Cross-origin documents without a `Timing-Allow-Origin` header report most phases as `0`.
- `resourceTiming` reads the entries of the current document, so a navigation resets them. Cross-origin resources without a `Timing-Allow-Origin` header hide their phases and sizes; they are reported with `timingHidden: true` and phases of `0`. `cached` is a heuristic (`transferSize === 0 && decodedBodySize > 0`).
- `heapDump` and `heapObjectsTracking` produce strings of many MB per target. Use them sparingly. For leaks, `heapGrowth` and `heapDiff` report the result instead of the snapshot.
- `traceCapture` writes the trace into a file and only its path into the output, so presenters stay small. A trace is usually a few hundred kB to a few MB per step. Tracing slows the page down, so use it to diagnose a regression rather than in every CI run. Register it in only one hook. Chrome traces one session per target at a time; if the next step starts while the previous trace still stops, `onStart` waits up to `startTimeoutInMilliseconds`. `traceSizeBytes` and `traceDataLoss` are not compared by `comparisonPresenter`.
- `longAnimationFrames` tells which scripts blocked the main thread, while `longTasks` only tells that it was blocked. Its buffer works like the one of `longTasks`: every `onStart` resets it, and a new document is read with `buffered: true`. `totalLoafBlockingDuration` is close to the Total Blocking Time, but counts frames, which can contain several tasks. Scripts are aggregated by url, function and invoker. Inline scripts have an empty `sourceURL`. The API needs Chromium 123 or later, otherwise `loafSupported` is `0` and all values are `0`. `comparisonPresenter` lists the top scripts of the current run below the chart of a step.
- `userTiming` measures the milestones of your application with the same budgets and comparison as the built-in metrics, e.g. `performance.measure('app:editor-ready', 'app:editor-start')` becomes `userTiming:measure:app:editor-ready`. Its buffer works like the one of `longTasks`: every `onStart` resets it. The latest entry of a name wins. Names are sanitized to letters, digits, `_`, `.`, `:` and `-`. Libraries and sites emit marks as well, often with dynamic names, so filter with `namePattern`. Names above `maxNames` per type are counted in `userTimingDroppedNames`. `comparisonPresenter` compares the `userTiming:` keys in milliseconds; with a custom `prefix` they are compared without unit.
- `appState` captures nothing without `expression`, which is only your option and never built from page data. It runs once per stop of `onTestStep` and `onTest`; its `onStart` and `onSampling` do nothing. The result has to be an object or an array: a throw, a non-serializable value or any other result writes no keys. Paths join segments with `.` and arrays by index (`items.0.id`). Values are strings: numbers and bigints via `String`, booleans `'true'`/`'false'`, `null` `'null'`, an empty object `'{}'`, an empty array `'[]'`; `undefined`, functions and symbols are skipped. Leaves beyond `maxPaths` and containers deeper than `maxDepth` are dropped in insertion order, so the same state always keeps the same paths. The values are captured raw: masking happens in `stateComparisonPresenter`, so other presenters such as `jsonChunkPresenter` write them unmasked. `statisticsPresenter`, `comparisonPresenter`, `markdownSummaryPresenter` and the compact run record skip these string keys.
- `storeActions` shows which actions a step dispatches to the store, e.g. that it now sends `loadUser` twice. It defines `window.__REDUX_DEVTOOLS_EXTENSION__` with `connect()`, which records every `send(action, state)` as its type and, for an object action, its other fields as JSON with sorted keys (cut at 2000 characters, nested at most 8 levels). The state is never read. An action without a string `type` is ignored, a string action is a type without payload. Only the types, their counts and one md5 digest of the payloads end up in the reports; `payload: 'none'` omits the digest. The digest hides a payload only as far as it is hard to guess: md5 is fast and unsalted, so a low-entropy payload such as `{by: 1}`, a user ID or an email address can be found by hashing candidates. Use `payload: 'none'` when payloads hold personal or secret data and the reports leave your machine. Types are sanitized like `userTiming` names, and `ignoreTypes` globs are matched against the unsanitized type.
  - **Libraries.** Zustand's `devtools` middleware, NgRx `StoreDevtoolsModule` and the NGXS devtools plugin call `connect()`, as read in their sources (Zustand 4.5.6 and `main`, NgRx 22.0.1 and `main`, NGXS `master`); none of them is tested against a real app yet. Redux Toolkit's `configureStore` and Redux's DevTools enhancer use `__REDUX_DEVTOOLS_EXTENSION_COMPOSE__` and the enhancer form of `__REDUX_DEVTOOLS_EXTENSION__` instead, which the shim only passes through so the store keeps working: their actions are **not recorded**, and this path is untested.
  - **Chromium only**, in port and fixture mode. The shim is registered with `Page.addScriptToEvaluateOnNewDocument` the first time the observer measures a target, so it runs before the app in every later document, and `onStart` evaluates it into the current one. A store that connected before the first `onStart` of its document is not seen, e.g. a page opened before the measurement started: register the observer in `onTest`, so it is in place before the test navigates.
  - An existing `__REDUX_DEVTOOLS_EXTENSION__`, e.g. the real extension in a headed profile with extensions, is kept: the observer then records nothing and logs a warning. Without it, the shim takes the place of the extension and DevTools sees no actions. Payloads cut at the size limit or with a getter that throws are counted and logged once as well.
  - Every `onStart` resets the recorded actions, like the buffer of `longTasks`; `sampling` and `onStop` report all actions since. Registering it in both `onTest` and `onTestStep` makes the steps reset the test's actions. The buffer belongs to one document: a navigation starts it empty, and actions in iframes are only seen on their own target. It keeps 1000 actions between two measurements and counts later ones in `storeActions:dropped`, which `comparisonPresenter` doesn't compare.
  - `comparisonPresenter` compares `storeActions:count` by its growth within the step, like other counters, and the sequence and the digest of a step with those of the baseline runs: see [Sequence changes](#sequence-changes).
- Finding memory leaks: repeat the suspicious step, e.g. opening and closing a dialog, with `repeatEach` and a budget like `{metric: 'heapGrowthBytes', max: 1024 * 1024, aggregate: 'median'}` on `heapGrowth`. When it grows, add `heapDiff` to see which classes survive, e.g. `Detached <div>` elements still referenced by a listener, and `writeSnapshots: true` to inspect their retainers in the Memory panel of DevTools. Compare growth across repeats rather than absolute values, as caches and lazily loaded code also grow once.
- `heapGrowth` and `heapDiff` measure a range, register them in `onTestStep` or `onTest`. Both force a garbage collection. Snapshots of `heapDiff` stall the page for up to seconds on large apps, and run one after another per target.
- In port mode, Playwright doesn't wait for the measurements. The reporter measures the hooks in order, so the snapshots don't overlap, but the next step already runs while the stop snapshot of the previous step is taken. Its allocations can then be counted for the previous step, and the last step of a test can be missing. The [fixture mode](#fixture-mode) awaits every measurement.
- `longTasks` keeps one buffer per page, which every `onStart` resets. Each step only measures its own long tasks, and `sampling` reports the growing values within the current step. Using it in both `onTest` and `onTestStep` makes the steps reset the test's buffer. After a navigation, the observer is reinstalled with `buffered: true` to include the new document's long tasks. `totalBlockingTime` is not limited to the window between FCP and Time to Interactive, so it differs from Lighthouse's TBT.

#### Plugins

`nativeChromiumPlugins` are `(client: CDP.Client) => Promise<any>` functions that observers list in `plugins`. They run before each measurement, in order, and their errors are swallowed.

| Plugin                       | CDP call                     |
|------------------------------|------------------------------|
| `performanceDomainPlugin`    | `Performance.enable`         |
| `heapProfilerDomainPlugin`   | `HeapProfiler.enable`        |
| `profilerDomainPlugin`       | `Profiler.enable`            |
| `cssDomainPlugin`            | `DOM.enable`, then `CSS.enable` |
| `networkDomainPlugin`        | `Network.enable`             |
| `heapGarbageCollectorPlugin` | `HeapProfiler.collectGarbage` |
| `storeActionsScriptPlugin`   | `Page.enable` and `Page.addScriptToEvaluateOnNewDocument` with the shim of `storeActions`, once per client; a failed registration is retried at the next measurement |
| `createThrottlingPlugin(conditions)` | Factory for a plugin that applies resolved `conditions` (`Emulation.setCPUThrottlingRate`, `Network.emulateNetworkConditions`, `Network.setCacheDisabled`). Used by the reporter for `conditions`. |

### Presenters

The presenters are available as `nativePresenters.<name>`. The sources are in [`packages/presenters/src/`](packages/presenters/src/).

| Presenter               | Output                                                                                     | Constructor options                                  |
|-------------------------|--------------------------------------------------------------------------------------------|------------------------------------------------------|
| `jsonChunkPresenter`    | JSON array of every chunk, streamed to disk ([format](#json-chunk-format))                 | `{outputDir: string; outputFile: string}`            |
| `jsonAggregatePresenter` | One JSON object with all chunks merged per test and step, written on close ([format](#json-aggregate-format)) | `{outputDir: string; outputFile: string; pretty?: boolean}` |
| `timelineDataPresenter` | JSON array of numeric data points, timestamps relative to each execution ([format](#timeline-data-format)) | `{outputDir: string; outputFile: string}` |
| `chartPresenter`        | Self-contained HTML report (Chart.js) with summary cards and a timeline per test and metric. Files written by observers, i.e. metrics ending with `File` such as `traceFile`, are linked in an "Artifacts" section | `{outputDir: string; outputFile: string; inlineAssets?: boolean /* true */}` |
| `comparisonPresenter`   | Stores each run in a history folder and compares the latest runs against a baseline. Writes HTML and JSON ([format](#comparison-report-format)) | `ComparisonPresenterOptions`, see below |
| `statisticsPresenter`   | JSON with count, min, max, mean, MAD and percentiles of every metric of every test and step across its executions, e.g. of `repeatEach` ([format](#statistics-report-format)) | `{outputDir: string; outputFile: string; percentiles?: number[] /* [0.5, 0.75, 0.95] */; includeRetries?: boolean /* false */; pretty?: boolean}` |
| `markdownSummaryPresenter` | Markdown table of every test and step with duration, selected metrics, the verdict of a `comparisonPresenter` and the budget violations. Also appended to the GitHub Actions job summary | `MarkdownSummaryPresenterOptions`, see below |
| `junitPresenter`        | JUnit XML with a testcase per test and step, their metrics as properties and in `system-out`, and every budget violation as a `<failure>`, for the test reports of GitLab and other CI tools | `JunitPresenterOptions`, see [below](#junitpresenter) |
| `csvPresenter`          | CSV with a row per test or step and metric (`test,step,metric,value,unit`), raw values in their native unit, for spreadsheets and BI tools | `{outputDir: string; outputFile: string; metrics?: string[]}`, see [below](#csvpresenter) |
| `waterfallPresenter`    | Self-contained HTML with a network waterfall and the transfer per domain of every HAR file of `networkActivity({har})`, linked to the HAR file | `{outputDir: string; outputFile: string; maxRequests?: number /* 200 */}` |
| `otlpPresenter`         | The final metric values of every test and step as OTLP gauges, sent to an OTLP/HTTP collector, written to a JSON file, or both | `OtlpPresenterOptions`, see below |
| `stateComparisonPresenter` | Compares the `appState:*` keys of every test and step with a committed JSON baseline, path by path, and writes a JSON and a Markdown report of the added, removed and changed paths ([format](#state-comparison-report-format)) | `StateComparisonPresenterOptions`, see [below](#statecomparisonpresenter) |

`timelineDataPresenter` and `chartPresenter` open their file in the constructor, `jsonChunkPresenter` with the first measurement. Make sure `outputDir` exists. If the file of `jsonChunkPresenter` cannot be written, it logs the error once and the run goes on without that report. `jsonAggregatePresenter` keeps the merged result in memory and only creates its file on `close()`, so `outputDir` must exist by the end of the run. `otlpPresenter` builds its request on `close()` as well and writes `file` without creating its folder. `comparisonPresenter`, `junitPresenter` and `csvPresenter` create their folders themselves.

#### `comparisonPresenter`

```ts
new nativePresenters.comparisonPresenter({
  historyDir: './performance-history', // required: one compact record per run is stored here
  outputDir: './',                     // required: where the reports are written
});
```

| Option                   | Type                           | Default                                                                                                             | Description                                                                                                                 |
|--------------------------|--------------------------------|---------------------------------------------------------------------------------------------------------------------|-----------------------------------------------------------------------------------------------------------------------------|
| `historyDir`             | `string`                       | none (required)                                                                                                     | Folder with the compact records of all previous runs. The current run is written there as `<runFilePrefix>-<ISO time>.json` when the presenter closes. See [History](#history). |
| `outputDir`              | `string`                       | none (required)                                                                                                     | Folder for the reports.                                                                                                     |
| `runFilePrefix`          | `string`                       | `'performance-run'`                                                                                                 | File name prefix of the current run in `historyDir`.                                                                        |
| `maxHistoryRuns`         | `number` (positive integer)    | `200`                                                                                                               | Runs with `runFilePrefix` kept in `historyDir`, including the current run. Older ones are deleted after the current run was written. The records of the shards of one run count as one run and are deleted together. |
| `historyStore`           | `HistoryStore`                 | none                                                                                                                | Remote copy of `historyDir` that fills it before the history is read and receives the record and the deletions of every run, e.g. `gitBranchHistoryStore`. See [History store](#history-store). |
| `visualReportOutputFile` | `string`                       | `'performance-comparison.html'`                                                                                     | HTML report file name.                                                                                                      |
| `inlineAssets`           | `boolean`                      | `true`                                                                                                              | Embed Chart.js into the HTML report, so it works offline. `false` loads the installed version from `cdn.jsdelivr.net`.        |
| `jsonReportOutputFile`   | `string`                       | `'performance-comparison.json'`                                                                                     | JSON report file name.                                                                                                      |
| `requiredMetrics`        | `string[]`                     | `['JSHeapUsedSize', 'TaskDuration', 'ScriptDuration', 'totalNetworkRequests', 'totalNetworkTransferSize', 'cpuProfileActiveTime']` | A run is compared only if it contains all of these metrics. The defaults need `allPerformanceMetrics`, `networkActivity` and `cpuProfiler`. |
| `comparedMetrics`        | `string[]`                     | every metric of a run                                                                                               | Restrict the compared metrics. `entityDuration` (wall time of the test or step, ms) is always compared.                      |
| `bandPercentile`         | `number` (0 to 0.5)            | `0.05`                                                                                                              | Lower band percentile of the chart. The upper band is `1 - bandPercentile`. Gauges are weighted by time, counters and totals show their compared value. |
| `recentRuns`             | `number`                       | `3`                                                                                                                 | Up to N latest runs, including the current one. Their median is compared.                                                    |
| `baselineWindow`         | `number`                       | `20`                                                                                                                | Number of runs before the recent runs that form the baseline, and the most runs of a [relative budget](#relative-budgets) baseline. |
| `relativeThreshold`      | `number`                       | `0.1`                                                                                                               | Minimum relative change to report (0.1 = 10 %).                                                                             |
| `zScoreThreshold`        | `number`                       | `2`                                                                                                                 | Minimum robust z-score (change / scaled MAD of the baseline) to report. Smaller changes are `noisy` once `minBaselineRuns` exist. |
| `minBaselineRuns`        | `number`                       | `3`                                                                                                                 | With fewer baseline runs, the report is `low-confidence` and only `relativeThreshold` applies. A [relative budget](#relative-budgets) needs this many runs with a value. |
| `runSortValue`           | `(run: RunSummary) => number`  | `run => run.startedAt`                                                                                              | Order of runs on the chart's x-axis.                                                                                        |
| `runLabel`               | `(run: RunSummary) => string`  | `run => new Date(run.startedAt).toLocaleString()`                                                                   | Label of runs on the chart's x-axis.                                                                                        |

The workflow has four steps:

1. Run the suite once. The report status is `no-baseline`, and this run becomes the baseline.
2. Keep the `historyDir` between runs. On CI runners that start empty, set a [`historyStore`](#history-store).
3. Runs 2 to 3 report `low-confidence`.
4. From `minBaselineRuns + 1` runs on, noise is separated from real changes.

Only runs measured under the same [conditions](#conditions) are compared. Runs without conditions count as `unthrottled`.

Tests are matched across runs by the Playwright test id. Steps are matched by test id, step name and occurrence.

##### Sequence changes

Strings such as `storeActions:sequence` and `eventLogSignature` are not compared as numbers, and the chart, the statistics and budgets skip them. For the store actions of `storeActions` and the events of [`eventLog`](#chromium-observers), the comparison takes the most frequent sequence of the recent runs and of the baseline runs (on a tie the latest), and the payload digest of the runs with that sequence, and lists the difference per test and step:

| Verdict | Meaning |
|---|---|
| `added <types> (+n)` / `removed <types> (-n)` | Action types dispatched more or less often than in the baseline, at most 20 listed with the true count |
| `reordered` | The same actions or events in another order |
| `payload changed` | The same sequence, but the payload digests differ. Only when both runs have a digest |
| `event <n> differs, baseline <event>, current <event> (+n, -n)` | Only for `eventLog`: the first event that differs, numbered from 1, with `(end of log)` for a side that already ended, and the number of added and removed events or `reordered` |
| `sequence changed, its entries could not be compared` | Only for `eventLog`: the signatures differ, but an event file is missing or could not be read |
| `new` / `missing` | The test or step has a sequence only in the recent runs, or only in the baseline |

The HTML report and the Markdown summary list them below the steps as *Sequence changes*, e.g. `Store actions: added loadUser (+1)`, or `Event log: event 3 differs, baseline request "GET https://example.com/api", current navigation "https://example.com/login" (reordered)`, with the texts of the page escaped. They hold no payload or digest. If `comparedMetrics` is set, only the signature metrics it names are compared (`storeActions:sequence`, `eventLogSignature`). These verdicts are informational: they never change the status of a step and never fail a run. Without a baseline, no step lists them.

`eventLogSignature` is only a hash, so its events are read from the files of `eventLog`, which it writes with `outputDir`. The record holds their path as the observer wrote it, relative to the working directory, so the events of the baseline are only compared if its files are still there, e.g. restored in CI like the history.

##### History

`historyDir` holds one compact record per run, a `RunSummary` with `version: 2` (see [Compact run record format](#compact-run-record-format)), of 40 to 80 kB for the example suite. While the tests run, the chunks of the current run are staged in a temporary folder outside of `historyDir`. When the presenter closes, it condenses them, writes the record, and then deletes the oldest records with its `runFilePrefix` beyond `maxHistoryRuns`. Deleting is best-effort: a failure is logged as a warning, the run goes on, and the next run cleans up again.

The history of earlier versions, one file of raw JSON chunks per run, is not read: these files are listed in `excludedRuns` of the report, never converted and never deleted, so remove them yourself once they're no longer needed. The comparison and [relative budgets](#relative-budgets) start with an empty history. Records of other versions and files of other prefixes are not deleted either.

> **Upgrading to version 2 of the run record.** The record gained `shard` and `partial` for [sharded runs](#sharding), so its `version` is now `2`. Records of version 1 are listed in `excludedRuns` as `Unsupported run record version 1` and are never deleted, so the comparison and relative budgets start over with an empty history once, e.g. a history cached in GitHub Actions. Delete the old records yourself, and record committed baselines again, as described for fixed baselines under [Relative budgets](#relative-budgets).

The records of a [sharded run](#sharding) count as one run. Records with the same non-empty `metadata.ciRunId` and the same `shard.total` form a group, which is merged by test and step into one run once every shard of it is in `historyDir`. A group that lacks a shard or holds one shard twice, a shard record without `ciRunId` and a group whose shards ran under different [conditions](#conditions) are never a baseline: each of their files is listed in `excludedRuns` with the reason, e.g. `Shard group 1/3 incomplete (ciRunId 123, 2 of 3 shards)`, `Duplicate shard 2/3 of ciRunId 42` or `Shard record without ciRunId cannot be grouped`. A merge with missing shards (`partial: true`) is never a baseline either and is listed as `Partial run with missing shards`. A run is never compared against the other shards of its own CI run. Pruning counts a complete group as one run and deletes its files together; it never deletes an incomplete group. The merged records of `playwright-performance-reporter merge`, `performance-run-<ciRunId>-<hash>-shards-<total>.json` (`<hash>` is the start of the MD5 of the raw `ciRunId`, which keeps ids apart that only differ in replaced characters), are not pruned, so delete old ones yourself.

The compact history is also what a coding agent reads to find the commit and the cause of a regression, see [Agent skill](#agent-skill).

##### History store

A CI runner usually starts without the `historyDir` of the previous job, so every run would find an empty history. `historyStore` keeps a remote copy of it, while `historyDir` stays the working copy:

1. Before the history is read, once per presenter, `pull(historyDir)` fills `historyDir` from the store. Budgets, pruning and the comparison all see the pulled records.
2. When the presenter closes, it writes the record of the current run and prunes the history, then calls `push({directory, written, deleted})` with the name of the record and the names of the pruned records, before it compares the runs.
3. A run discarded by `deleteOnFailure` calls `push` with its record in `deleted`, so it never becomes part of the remote history either.

A store that rejects never fails the run: a failed `pull` is logged as a warning and the run continues on the local files, a failed `push` is logged as a warning and the local history and the reports stay intact.

The built-in `gitBranchHistoryStore` keeps the records on a branch of a git repository, without cache keys:

```ts
import {gitBranchHistoryStore, nativePresenters} from 'playwright-performance-reporter';

new nativePresenters.comparisonPresenter({
  historyDir: './performance-history',
  outputDir: './',
  historyStore: gitBranchHistoryStore({
    branch: 'performance-history', // required, created as an orphan branch on the first push
    remote: 'origin',              // a remote of the current repository or a URL, default 'origin'
    path: 'performance-history',   // folder of the records on the branch, default 'performance-history'
  }),
});
```

| Behaviour     | Details |
|---------------|---------|
| Working copy  | Every `pull` and `push` works in its own shallow clone of the branch in the temporary folder, removed afterwards. The checkout of the project is never touched, not even when `GIT_DIR` or `GIT_WORK_TREE` point at it, so `actions/checkout` needs no `fetch-depth: 0`. |
| Pull          | Copies every file of `path` on the branch into `historyDir` and keeps local files the branch lacks. A missing branch is an empty history, and a `path` that is a symbolic link on the branch is skipped with a warning. |
| Push          | Copies the `written` records into `path`, removes the `deleted` ones, and commits and pushes only if something changed. If another job pushed first, it rebases onto that push and tries again, three attempts in all; any other rejection fails at once. It never force-pushes, and it refuses a branch whose `path` is a symbolic link. |
| Credentials   | A remote name is resolved with `git remote get-url` in the current directory, and the `http.<url>.extraheader` entries of its git config, where `actions/checkout` keeps the token, are copied into the clone when `<url>` is a prefix of the remote URL; an unscoped `http.extraheader` only for a remote name, never for a URL given as `remote`. git never prompts for credentials, and credentials in URLs and `extraheader` values are removed from errors. |
| Read-only     | Without write access, e.g. on pull requests from forks, `pull` works and `push` only logs a warning. |
| Validation    | `branch`, `remote` and `path` are checked when the store is created, which throws on a branch git rejects, a remote that starts with `-`, or a `path` that is absolute or leaves the repository. |

Concurrent jobs that push to the same branch are not locked against each other: each one rebases its record onto the others, and after three rejected attempts its push is a warning.

For any other location, e.g. a bucket or an artifact, implement `HistoryStore` yourself. Names in `written` and `deleted` are file names relative to `directory`, never paths, and a store ignores names it doesn't hold:

```ts
import fs from 'node:fs/promises';
import path from 'node:path';
import type {HistoryStore} from 'playwright-performance-reporter';

function folderHistoryStore(remoteDirectory: string): HistoryStore {
  return {
    async pull(directory) {
      await fs.mkdir(directory, {recursive: true});
      await fs.mkdir(remoteDirectory, {recursive: true});
      for (const entry of await fs.readdir(remoteDirectory, {withFileTypes: true})) {
        if (entry.isFile()) {
          await fs.copyFile(path.join(remoteDirectory, entry.name), path.join(directory, entry.name));
        }
      }
    },
    async push({directory, written, deleted}) {
      await fs.mkdir(remoteDirectory, {recursive: true});
      for (const name of written) {
        await fs.copyFile(path.join(directory, name), path.join(remoteDirectory, name));
      }
      for (const name of deleted) {
        await fs.rm(path.join(remoteDirectory, name), {force: true});
      }
    },
  };
}
```

A runnable store of this kind is in [`example/history-store.ts`](example/history-store.ts) with [`example/playwright.history-store.config.ts`](example/playwright.history-store.config.ts) (`cd example && pnpm run test:history-store`).

#### `markdownSummaryPresenter`

```ts
const comparison = new nativePresenters.comparisonPresenter({historyDir: './performance-history', outputDir: './'});

presenters: [
  comparison,
  new nativePresenters.markdownSummaryPresenter({outputDir: './', outputFile: 'performance-summary.md', comparison}),
],
```

| Option              | Type                  | Default                                                                                  | Description                                                                                       |
|---------------------|-----------------------|------------------------------------------------------------------------------------------|---------------------------------------------------------------------------------------------------|
| `outputDir`         | `string`              | none (required)                                                                          | Folder of the summary. Must exist at the end of the run.                                          |
| `outputFile`        | `string`              | none (required)                                                                          | File name of the summary.                                                                          |
| `metrics`           | `string[]`            | `['largestContentfulPaint', 'totalBlockingTime', 'JSHeapUsedSize', 'totalNetworkTransferSize']` | Columns besides the duration, from the latest `stopMetrics` of a test or step, pages preferred.   |
| `comparison`        | `ComparisonPresenter` | none                                                                                     | Adds the verdict and the most severe change of every test and step. Pass the same instance as in `presenters`. |
| `githubStepSummary` | `boolean`             | `true`                                                                                   | Append the summary to `$GITHUB_STEP_SUMMARY` when it's set, so it shows up on the run page of GitHub Actions. |
| `title`             | `string`              | `'Performance report'`                                                                   | Heading of the summary.                                                                            |

Example output:

```markdown
## Performance report

5 step(s) · 1 regressed · 0 improved · 4 mixed · 0 budget violation(s) · commit `eb52763`

| Test / step | Duration | LCP | TBT | JS heap | Transfer | Verdict |
|---|---:|---:|---:|---:|---:|---|
| **chromium > example.spec.ts > Navigate GitHub profile tabs** | 21.07 s | – | – | – | – | 🟡 mixed |
| Open profile | 1.93 s | 1.62 s | 482 ms | 10.7 MB | – | 🔴 regressed (+23 % LCP) |
```

Budget violations are listed below the table if `budgets` are configured, followed by *Skipped budget rules*, the [relative budgets](#relative-budgets) or their tests and steps without a baseline, and *Unchecked budget rules*, the [rules that checked nothing or only part of the executions](#unchecked-rules). Each of the two is only there if it has rules, and the line above the table then counts them as `N budget rule(s) skipped`, `N budget rule(s) unchecked` and `N budget rule(s) partly unchecked`. Presenters receive them through the optional `onBudgetViolations(violations)`, `onBudgetSkipped(skipped)` and `onBudgetUnchecked(unchecked)` of `PresenterWriter`, which are called before `close`.

#### `junitPresenter`

Writes one JUnit XML file on `close()`, which GitLab (`artifacts:reports:junit`) and other CI tools that read Playwright's own `junit` reporter show as test reports.

```ts
presenters: [
  new nativePresenters.junitPresenter({outputDir: './', outputFile: 'performance-junit.xml'}),
],
```

| Option         | Type                          | Default                                                                                  | Description                                                                                       |
|----------------|-------------------------------|------------------------------------------------------------------------------------------|---------------------------------------------------------------------------------------------------|
| `outputDir`    | `string`                      | none (required)                                                                          | Folder of the file, created if missing.                                                           |
| `outputFile`   | `string`                      | none (required)                                                                          | File name of the report, e.g. `performance-junit.xml`.                                             |
| `metrics`      | `string[]`                    | `['largestContentfulPaint', 'totalBlockingTime', 'JSHeapUsedSize', 'totalNetworkTransferSize']` | Metrics of every testcase besides the duration, from the latest `stopMetrics`, pages preferred. A metric a test or step doesn't have is left out. |
| `title`        | `string`                      | `'Performance report'`                                                                   | `name` of `<testsuites>` and `<testsuite>`.                                                        |
| `violationsAs` | `'failure' \| 'system-out'`   | `'failure'`                                                                              | Where budget violations go: a `<failure type="BudgetViolation">` of the testcase they name, or lines of its `<system-out>`. |

The file holds one `<testsuites>` with one `<testsuite>` (`tests`, `failures`, `errors="0"`, `skipped="0"`, `time` in seconds, the sum of the tests without their steps):

- **Testcases**: every test is a testcase with `classname` and `name` set to its title path, e.g. `chromium > example.spec.ts > Navigate GitHub profile tabs`; every step is a testcase with the test as `classname` and the step title as `name`. The duration is the first `<property>` (raw milliseconds) and the first line of `<system-out>`, followed by the selected metrics, raw in `<properties>` and formatted in `<system-out>`.
- **Names**: a name is unique per `classname`, as GitLab requires. A repeat of `repeatEach` is `<title> (repeat n)`, and its steps use that name as `classname`; a step title used twice in one test becomes `<step> (2)`, any other clash `<name> (2)`, `<name> (3)`, ... The first keeps the plain name. A step whose test wasn't measured has the `classname` `(unknown test)`. Dashboards track tests by these names, so they stay stable across runs.
- **Budget violations**: with `violationsAs: 'failure'` every violation becomes a `<failure message="..." type="BudgetViolation">` of each testcase whose title is the name of the violation, with the line of the log as message and text. A violation that matches no testcase goes to a testcase named `Budget`. `failures` counts the testcases with at least one failure, so a run without budgets has `failures="0"`. Skipped and unchecked budget rules (`onBudgetSkipped`, `onBudgetUnchecked`) are not written.

> **Note:** With `violationsAs: 'failure'` a test that Playwright passed shows up as failed in the test report of the CI if it breaks a budget. Use `violationsAs: 'system-out'` to keep the test green there and still read the violations in its output. The pass or fail of the Playwright test itself is not part of the file. The format follows what GitLab documents and what Playwright's `junit` reporter writes; Jenkins and Azure DevOps were not verified.

#### `csvPresenter`

Writes one CSV file on `close()` for spreadsheets and BI tools, with a row per test or step and metric.

```ts
presenters: [
  new nativePresenters.csvPresenter({outputDir: './', outputFile: 'performance.csv'}),
],
```

| Option       | Type       | Default                                                                                  | Description                                                                                       |
|--------------|------------|------------------------------------------------------------------------------------------|---------------------------------------------------------------------------------------------------|
| `outputDir`  | `string`   | none (required)                                                                          | Folder of the file, created if missing.                                                           |
| `outputFile` | `string`   | none (required)                                                                          | File name of the report, e.g. `performance.csv`.                                                   |
| `metrics`    | `string[]` | `['largestContentfulPaint', 'totalBlockingTime', 'JSHeapUsedSize', 'totalNetworkTransferSize']` | Metrics of every test and step besides the duration, from the latest `stopMetrics`, pages preferred. A metric a test or step doesn't have gets no row. |

```csv
test,step,metric,value,unit
chromium > example.spec.ts > Navigate GitHub profile tabs,,duration,21070,ms
chromium > example.spec.ts > Navigate GitHub profile tabs,Open profile,duration,1930,ms
chromium > example.spec.ts > Navigate GitHub profile tabs,Open profile,largestContentfulPaint,1620,ms
chromium > example.spec.ts > Navigate GitHub profile tabs,Open profile,JSHeapUsedSize,11219763,bytes
```

- **Columns**: `test` is the test, `step` the step (empty in the rows of the test itself), `metric` the metric name, the duration first as `duration`, then the selected metrics in their order. `unit` is `ms`, `s`, `bytes`, `count` or `score`.
- **Values**: raw numbers in the native unit of the metric (milliseconds, bytes, ...), written with `String(value)`, so the decimal separator is always a `.` whatever the locale, e.g. `1234.5`; a value that is not a finite number leaves the cell empty. Format or convert them in the spreadsheet.
- **Names**: the same as the `classname` and `name` of the [`junitPresenter`](#junitpresenter), so both files name a test alike: `<title> (repeat n)` for repeats, `<step> (2)` for a step title used twice in one test, `(unknown test)` for a step without a measured test.
- **Quoting**: [RFC 4180](https://www.rfc-editor.org/rfc/rfc4180), lines end with CRLF, and a cell is quoted only if it holds a comma, a double quote or a line break, a quote doubled inside it (`"Open ""Settings"", then save"`).

The file has no title and holds no budget violations; read them from the log, the [`markdownSummaryPresenter`](#markdownsummarypresenter) or the [`junitPresenter`](#junitpresenter).

#### `stateComparisonPresenter`

Captures what a test leaves behind in the application, e.g. a flipped feature flag or a new store key, without a hand-written assertion: `appState` records the state at the stop of every step and test, and this presenter compares it with a baseline committed to the repository, like a Playwright or Jest snapshot.

```ts
browsers: {
  chromium: {
    onTest: {metrics: [new nativeChromiumObservers.appState({expression: 'window.__store.getState()'})]},
    onTestStep: {metrics: [new nativeChromiumObservers.appState({expression: 'window.__store.getState()'})]},
  },
},
presenters: [
  new nativePresenters.stateComparisonPresenter({
    baselineFile: './tests/state-baseline.json', // committed, created by the first run
    outputDir: './',
    outputFile: 'state-comparison.json',         // the Markdown report is state-comparison.md
    ignorePaths: ['session.*'],
    maskPaths: {'user.lastLogin': '<date>'},
  }),
],
```

| Option          | Type                     | Default         | Description |
|-----------------|--------------------------|-----------------|-------------|
| `baselineFile`  | `string`                 | none (required) | The committed baseline, relative to the working directory of Playwright. Its folder is created when missing. |
| `outputDir`     | `string`                 | none (required) | Folder of the reports, created when missing. |
| `outputFile`    | `string`                 | none (required) | File name of the JSON report. The Markdown report has the same stem and `.md`. |
| `ignorePaths`   | `string[]`               | `[]`            | Globs of paths left out of the run and the baseline, before anything else. `*` matches any text, dots included, so `session.*` covers the whole subtree; `?` matches one character. |
| `maskPaths`     | `Record<string, string>` | `{}`            | Glob of a path to the placeholder that replaces its value, e.g. a timestamp or an id. The first matching glob wins. |
| `secretPattern` | `RegExp \| false`        | `/token\|password\|passwd\|secret\|authorization\|cookie\|api[-_]?key/i` | Path segments whose values become `[masked]`. Matched on the segments of the path, never on values. A `RegExp` replaces the default, `false` turns it off. `maskPaths` outrank it. |
| `update`        | `boolean`                | `false`         | Rewrite the baseline with the current state instead of comparing. The environment variable `UPDATE_STATE_BASELINE=1` does the same. |
| `failOnDiff`    | `boolean`                | `false`         | Log an error and set `failed: true` in the report when a state differs from the baseline. |

How it behaves:

- Entries are keyed `<test name> :: <step name>`, and a test's own entry by its test name alone. The test name begins with the project, e.g. ` > chromium > app-state.spec.ts > Check out :: Enable the new checkout`. The last measurement of an entry wins, so two steps of one test with the same name share an entry, and a repeated test keeps its last execution.
- Order: `ignorePaths` drop paths from both sides, then `maskPaths` and the secret pattern replace values, then the paths are compared. Masking applies to the baseline file as it is written, and to the baseline as it is read, so a rotating token is no difference.
- A missing baseline is created, and the run passes, in CI as well. Commit the file it writes.
- With `update` or `UPDATE_STATE_BASELINE=1` the baseline is rewritten and nothing is compared, e.g. `UPDATE_STATE_BASELINE=1 npx playwright test`.
- Otherwise every entry is compared path by path. Entries without a difference are left out of the reports. An entry only in the run is entirely added, one only in the baseline entirely removed, e.g. a test that was skipped.
- `failOnDiff` doesn't change the exit code of Playwright yet. Read `failed` from the JSON report to fail a CI job.
- An invalid or unreadable baseline (no JSON, another `version`, another shape) is logged with its path and the structural reason, never with its values, and the report has `failed: true` and `baselineInvalid`. The file is not overwritten, except by `update`.
- When no `appState:*` key was collected at all, e.g. `appState` is missing from the observers, the baseline is not touched, not even with `update`: a warning is logged and an empty report is written.
- `delete()` (`deleteOnFailure`) removes the reports, never the baseline.

> [!WARNING]
> **Security:** the baseline is committed, and the application state may hold secrets or personal data. Capture only what you need, e.g. `window.__store.getState().features` instead of the whole store, and cover what remains with `ignorePaths` and `maskPaths`. The default secret pattern only matches the segments of a path, never its value: a secret under a neutral key is written in clear text, e.g. `headers: [{name: 'token', value: 'abc'}]` (the paths `headers.0.name` and `headers.0.value`) or `header: 'Bearer abc'`, so cover such paths with `maskPaths`. Masking happens in this presenter: other presenters, e.g. `jsonChunkPresenter`, still write the raw `appState:*` values, so don't upload their output publicly.

A runnable setup is in [`example/playwright.app-state.config.ts`](example/playwright.app-state.config.ts) with the options in [`example/performance-options.app-state.ts`](example/performance-options.app-state.ts) (`cd example && pnpm run test:app-state`). Its committed baseline `example/tests-app-state/state-baseline.json` holds one seeded difference, so every run reports `features.newCheckout: false → true`; its `token` is `[masked]` and its volatile `session.*` ignored. The reports are described in [State comparison report format](#state-comparison-report-format).

#### Sharding

With `--shard=i/n` every shard runs on its own machine with its own reporter, so each shard writes the aggregate, comparison, summary and history record of its own tests only. Merge them into one run, so charts and verdicts cover the whole suite and a baseline never mixes partial and full runs. Relative budgets on the merged run need `mergeShards()` in port mode (see below), as the `merge` command has no budget option. Which way depends on the [mode](#configuration-reference):

| Mode | Run the shards with | Merge with | Result |
|---|---|---|---|
| Port, also [per worker](#multiple-workers) | `npx playwright test --shard=i/n`, the reporter as usual | `npx playwright-performance-reporter merge <dir...>` or `mergeShards()` | Every shard record carries its `shard`. The merge writes one aggregate, comparison, Markdown summary and history record. |
| [Fixture](#fixture-mode) | `npx playwright test --shard=i/n --reporter=blob` | `npx playwright merge-reports --config playwright.config.ts ./blob-report` | The presenters and budgets run once during Playwright's merge and write one unsharded run. The merge command of the reporter is not needed. |

In port mode:

1. Give every shard its own output folder, holding the history folder of its `comparisonPresenter` (default `performance-history`) and the file of its `jsonAggregatePresenter` (default `performance-aggregate.json`). Both presenters are required. On CI every shard has its own machine, so the defaults `historyDir: './performance-history'` and `outputFile: 'performance-aggregate.json'` with `outputDir: './'` already do this.
2. The reporter records the shard of `FullConfig.shard` in `onBegin` and writes it as `shard: {current, total}` into the run record. The shards of one CI run are recognized by `metadata.ciRunId`, which is detected on GitHub Actions (`GITHUB_RUN_ID`) and GitLab CI (`CI_PIPELINE_ID`). On other CI systems, set it yourself, e.g. `metadata: {ciRunId: process.env.BUILD_ID ?? ''}`.
3. Collect the folders of all shards on one machine and merge them:

```bash
npx playwright-performance-reporter merge shard-1 shard-2 shard-3 --history performance-history
```

The command reads the newest shard record of each folder's history and its aggregate, validates all of them and only then writes, into `--out`:

- the union of the shard aggregates (`--aggregate-file`, default `performance-aggregate.json`),
- `performance-comparison.json` and `performance-comparison.html`, the merged run compared against `--history`,
- the Markdown summary (`--summary-file`, default `performance-summary.md`), also appended to `$GITHUB_STEP_SUMMARY`,
- with `--history`, the merged record `performance-run-<ciRunId>-<hash>-shards-<total>.json` in that folder. A repeated merge of the same CI run overwrites it instead of adding a run. Without `--history` the merged run has no baseline and no record is written.

| Flag | Default | Description |
|---|---|---|
| `--allow-partial` | off | Merge although shards are missing. The merged run is marked `partial: true` and never becomes a baseline. |
| `--out <dir>` | the working directory | Folder of the merged reports. |
| `--history <dir>` | none | History the merged run is compared against and written into. It must not lie inside a shard folder, where the shard records would count twice. |
| `--history-folder <name>` | `performance-history` | History folder inside each shard folder. |
| `--aggregate-file <name>` | `performance-aggregate.json` | Aggregate file inside each shard folder, and of the merge. |
| `--summary-file <name>` | `performance-summary.md` | File name of the merged Markdown summary. |
| `--json` | off | Print the result, or the error (a usage error too), as JSON on stdout. Logs go to stderr. |
| `-h`, `--help` | | Print the usage with examples. |

Exit codes: `0` merged, `1` the shards cannot be merged, `2` wrong usage or an unexpected error such as an unwritable file. A merge that cannot be done writes nothing and names the folder or shard and the fix:

| Code | Cause |
|---|---|
| `no-input` | No folder given, or a folder without a shard record or aggregate. |
| `unsharded-record` | A record of a run without `--shard`. |
| `total-mismatch` | The shards were started with different totals. |
| `run-mismatch` | The shards come from different CI runs (`ciRunId`), or one test was measured by two shards. |
| `invalid-shard` | The record of a shard folder has an invalid `shard`, e.g. `current` outside `1` to `total`. |
| `duplicate-shard` | A shard is present twice. A rerun of one shard on GitHub Actions keeps `GITHUB_RUN_ID`, so pass only the latest output of a shard. |
| `missing-shard` | A shard is missing. The only problem `--allow-partial` overrides. |
| `conditions-mismatch` | The shards ran under different [conditions](#conditions). Different hardware is not detected, so run every shard on the same runner type. |
| `history-overlap` | `--history` lies inside a shard folder. |

The merged comparison uses the defaults of `comparisonPresenter`, so its `requiredMetrics` need `allPerformanceMetrics`, `networkActivity` and `cpuProfiler` in the shards; otherwise it reports `invalid-current-run`. The `merge` command evaluates no budgets. The same merge is available as `mergeShards()`, which also evaluates `budgets` on the merged run, [relative ones](#relative-budgets) against `historyDir`, logs and, with `annotate`, annotates them on GitHub Actions like the reporter, and returns the violations, the skipped and the [unchecked rules](#unchecked-rules) instead of failing, whatever `onViolation` and `onUnchecked` say:

```ts
import {mergeShards, MergeShardsError} from 'playwright-performance-reporter';

try {
  const result = await mergeShards({
    dirs: ['shard-1', 'shard-2'],
    historyDir: 'performance-history',
    outDir: 'merged',
    budgets: {rules: [{metric: 'largestContentfulPaint', relative: {max: 0.1}}]},
  });
  // {total: 2, present: [1, 2], missing: [], partial: false, written: [...], budgets: {violations, skipped, unchecked}}
  const checkedNothing = result.budgets?.unchecked?.some(({kind}) => kind === 'unchecked') ?? false;
  if (checkedNothing || (result.budgets?.violations.length ?? 0) > 0) {
    process.exitCode = 1;
  }
} catch (error) {
  if (error instanceof MergeShardsError) {
    console.error(error.code, error.message, error.details);
  }
  throw error;
}
```

`mergeShards` takes `dirs`, `allowPartial`, `outDir`, `historyDir`, `historyFolder`, `aggregateFile`, `summaryFile`, `githubStepSummary` (default `true`) and `budgets`. Static budgets keep working in every shard; relative budgets of a shard only see that shard's history, so evaluate them on the merged run with `mergeShards()`. A shard never fails on a rule that checked nothing, even with `onUnchecked: 'fail'`, as another shard may check it. A runnable setup is [`example/playwright.shard.config.ts`](example/playwright.shard.config.ts) (`cd example && pnpm run test:shard && pnpm run merge:shard`). The GitHub Actions workflow is under [Sharded run](#sharded-run).

#### GitHub Actions

The workflow below keeps the history of `comparisonPresenter` on the branch `performance-history` of the repository with [`gitBranchHistoryStore`](#history-store), writes the summary to the job summary, comments it on pull requests, and uploads the HTML reports. Runs on `main` push their records, while pull requests only read them, so a change under review never becomes the baseline:

```ts
import {gitBranchHistoryStore, nativePresenters} from 'playwright-performance-reporter';

const store = gitBranchHistoryStore({branch: 'performance-history'});

new nativePresenters.comparisonPresenter({
  historyDir: './performance-history',
  outputDir: './',
  historyStore: process.env.GITHUB_REF === 'refs/heads/main' ? store : {pull: store.pull, async push() {}},
});
```

The job needs `contents: write` to push the branch. `actions/checkout` keeps the token in the git config of the checkout, which the store uses, so it needs no further secret:


```yaml
permissions:
  contents: write
  pull-requests: write

jobs:
  performance:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - run: npm ci && npx playwright install --with-deps chromium
      - run: npx playwright test
      - uses: marocchino/sticky-pull-request-comment@v2
        if: always() && github.event_name == 'pull_request'
        with:
          header: performance
          path: performance-summary.md
      - uses: actions/upload-artifact@v4
        if: always()
        with:
          name: performance-reports
          path: |
            performance-*.html
            performance-*.json
```

Run the same runner type for every run, as the comparison is only meaningful on similar machines. The `metadata` of every run records the machine. Jobs that push at the same time rebase their records onto each other, see [History store](#history-store); with `concurrency` on the workflow they run one after another instead.

Budget violations, skipped and unchecked budget rules of this job also appear as annotations of the run, see [Annotations on GitHub Actions](#annotations-on-github-actions); `budgets: {annotate: false}` turns them off.

#### `otlpPresenter`

```ts
new nativePresenters.otlpPresenter({
  endpoint: 'http://localhost:4318',                      // OTLP/HTTP collector, the request goes to /v1/metrics
  headers: {Authorization: `Bearer ${process.env.OTLP_TOKEN}`},
  file: './performance-otlp.json',                        // and/or a copy of the request as a file
});
```

On `close()` the presenter builds one OTLP/HTTP JSON `ExportMetricsServiceRequest` of the final values of every test and step and sends it to `endpoint`, writes it to `file`, or both.

| Option               | Type                     | Default                  | Description                                                                                                  |
|----------------------|--------------------------|--------------------------|--------------------------------------------------------------------------------------------------------------|
| `endpoint`           | `string`                 | none                     | URL of the collector. A trailing `/` is stripped and `/v1/metrics` appended unless the path already ends with it. `http:` is allowed for local collectors. |
| `file`               | `string`                 | none                     | Path of the JSON file, the same body as the request. Its folder must exist.                                  |
| `headers`            | `Record<string, string>` | none                     | Headers of the request, e.g. `Authorization`. `Content-Type` is always `application/json`, a `content-type` of your own is dropped. |
| `timeoutMs`          | `number`                 | `10000`                  | Milliseconds to wait for the collector before the export fails.                                             |
| `metrics`            | `string[]`               | every numeric metric     | Metrics to export; names that no test or step has are ignored.                                               |
| `resourceAttributes` | `Record<string, string>` | none                     | Attributes of the resource, replacing the defaults below.                                                    |

The request contains:

- **Resource**: `service.name` `'playwright-performance-reporter'`, then the [`metadata`](#options) of the run (`commit`, `branch`, `platform`, ...), then `resourceAttributes`; later keys replace earlier ones. The scope is named `'playwright-performance-reporter'`.
- **Metrics**: one gauge per metric, named by the metric key without a prefix (`JSHeapUsedSize`, `largestContentfulPaint`, ...), with the UCUM unit of the metric: bytes `'By'`, milliseconds `'ms'`, seconds `'s'`, counts and scores `'1'`. Bytes and counts are `asInt` when they are safe integers, everything else `asDouble`.
- **Data points**: one per test and step that has the metric, its latest `stopMetrics` value with pages preferred over other targets, timestamped with the end of the test or step. Values that aren't finite numbers are left out, as are tests and steps without an end time.
- **Attributes of a data point**: `test.name` and `test.case.id` (the Playwright test id); a step adds `test.step.id` and `test.step.name`. With `repeatEach`, every repeat is its own data point with the integer attribute `repeatEachIndex`.

The export never fails the run:

- A failure is logged and `close()` returns `false`. Only the origin and path of the endpoint and the HTTP status or the name and code of the error are logged; header values, the query and credentials in the URL are never logged.
- There is one attempt and no retries. Only a 2xx response counts as success, and redirects are not followed, so `Authorization` is never sent to another host.
- With both `endpoint` and `file`, each is exported on its own: a failed request still writes the file and vice versa.
- Without data points nothing is sent, but the file is still written.
- With neither `endpoint` nor `file`, the constructor logs an error and `close()` exports nothing and returns `false`.
- Credentials in the URL (`https://user:pass@host`) are rejected by Node's `fetch`; pass them in the `Authorization` header.
- With `deleteOnFailure`, `delete()` removes the file it wrote. Metrics already sent to the collector cannot be recalled.

The request is JSON without compression. Protobuf, gzip, the `OTEL_*` environment variables and metric types other than gauges are not supported.

##### Sharded run

With [sharding](#sharding) in port mode, every shard uploads its history folder and aggregate as an artifact of its own, and a merge job merges them against the history kept in the cache. The shards start without a history, so each of them holds only its own record. The config keeps the defaults of the merge: `comparisonPresenter({historyDir: './performance-history', outputDir: './'})` and `jsonAggregatePresenter({outputDir: './', outputFile: 'performance-aggregate.json'})`.

```yaml
jobs:
  test:
    runs-on: ubuntu-latest
    strategy:
      fail-fast: false
      matrix:
        shard: [1, 2, 3]
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - run: npm ci && npx playwright install --with-deps chromium
      - run: npx playwright test --shard=${{ matrix.shard }}/3
      - uses: actions/upload-artifact@v4
        if: always()
        with:
          name: performance-shard-${{ matrix.shard }}
          path: |
            performance-history/
            performance-aggregate.json

  merge:
    needs: test
    if: ${{ !cancelled() }}
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - run: npm ci
      - uses: actions/cache@v4
        with:
          path: performance-history
          key: performance-history-${{ github.ref_name }}-${{ github.run_id }}
          restore-keys: |
            performance-history-${{ github.ref_name }}-
            performance-history-main-
      - uses: actions/download-artifact@v4
        with:
          pattern: performance-shard-*
          path: shards
      - run: npx playwright-performance-reporter merge shards/* --history performance-history --out merged
      - uses: marocchino/sticky-pull-request-comment@v2
        if: always() && github.event_name == 'pull_request'
        with:
          header: performance
          path: merged/performance-summary.md
      - uses: actions/upload-artifact@v4
        if: always()
        with:
          name: performance-reports
          path: merged/
```

- `download-artifact` puts every artifact into its own folder, `shards/performance-shard-<n>/`, which is one shard folder of the merge.
- The merge fails with exit code 1 when a shard is missing, e.g. as its job failed before the upload. Add `--allow-partial` only if a partial run should still be reported; it never becomes a baseline.
- The `merge` command evaluates no budgets. For [relative budgets](#relative-budgets) on the merged run, replace its step with a script that calls `mergeShards()` of [Sharding](#sharding) with the same folders, `historyDir: 'performance-history'`, `outDir: 'merged'` and your `budgets`, and sets `process.exitCode = 1` on violations and, if you want, on unchecked rules.
- Use the same runner type and the same total in every run, so the merged runs are comparable.
- A rerun keeps `GITHUB_RUN_ID`. If two outputs of one shard reach the merge, it fails with `duplicate-shard`, and two records of one shard in a history exclude their group (`Duplicate shard 2/3 of ciRunId ...`). Merge only the latest output of every shard. A repeated merge of the same run overwrites its merged record.

### Output format

All types are exported from the package root and live in [`packages/core/src/types/`](packages/core/src/types/), [`packages/metrics-engine/src/types/options.interfaces.ts`](packages/metrics-engine/src/types/options.interfaces.ts) and the `*.interfaces.ts` of the presenters in [`packages/presenters/src/`](packages/presenters/src/).

#### JSON Schemas

The package ships a [JSON Schema](https://json-schema.org/) (draft 2020-12) for its JSON reports and run records, generated from these types. They are the full reference of the formats below, which only show trimmed examples. Each is exported as `playwright-performance-reporter/schemas/<file>` and has a stable `$id` (`https://unpkg.com/playwright-performance-reporter/schemas/<file>`):

| Schema file                       | Validates                                                                              | Version                       |
|-----------------------------------|----------------------------------------------------------------------------------------|-------------------------------|
| `chunk.schema.json`               | The file of `jsonChunkPresenter`, an array of chunks ([format](#json-chunk-format))    | format version 1 (`x-format-version`) |
| `aggregate.schema.json`           | The file of `jsonAggregatePresenter` ([format](#json-aggregate-format))                | format version 1 (`x-format-version`) |
| `timeline-data.schema.json`       | The file of `timelineDataPresenter` ([format](#timeline-data-format))                  | format version 1 (`x-format-version`) |
| `comparison-report.schema.json`   | The JSON report of `comparisonPresenter` ([format](#comparison-report-format))         | `schemaVersion: 1`            |
| `statistics-report.schema.json`   | The file of `statisticsPresenter` ([format](#statistics-report-format))                | `schemaVersion: 1`            |
| `run-record.schema.json`          | A compact run record in `historyDir` of `comparisonPresenter` ([format](#compact-run-record-format)) | `version: 2`  |
| `state-comparison-report.schema.json` | The JSON report of `stateComparisonPresenter` ([format](#state-comparison-report-format)) | `version: 1` |

`otlpPresenter` has no schema here, as its file is an OTLP/HTTP JSON request defined by OpenTelemetry. Records of version 1 of earlier releases do not validate, the reporter skips them as well.

Validate a file with any draft 2020-12 validator, e.g. [Ajv](https://ajv.js.org/). Ajv rejects unknown keywords in its default strict mode, so register `x-format-version`:

```js
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import Ajv2020 from 'ajv/dist/2020.js';

const require = createRequire(import.meta.url);
const schema = require('playwright-performance-reporter/schemas/comparison-report.schema.json');
const ajv = new Ajv2020({allErrors: true});
ajv.addKeyword('x-format-version');
const validate = ajv.compile(schema);

const report = JSON.parse(readFileSync('performance-comparison.json', 'utf8'));
if (!validate(report)) {
  console.error(validate.errors);
  process.exit(1);
}
```

Every object of the schemas is open, as custom observers add their own metric keys and new reporter versions add fields: ignore keys you do not know. A new optional field is a minor release and keeps the schema file. A breaking change of a format publishes a new file next to the old one, e.g. `chunk.v2.schema.json`, so a schema you pinned keeps describing the files it was written for. The chunk, aggregate and timeline files carry no version key of their own; their schemas state the format version in `description` and `x-format-version`.

#### JSON chunk format

`jsonChunkPresenter` writes `ResultAccumulator[]` ([`chunk.schema.json`](packages/playwright-performance-reporter/schemas/chunk.schema.json)). Every chunk holds one measurement. To get the full picture of a test, merge all chunks with the same keys, or use [`jsonAggregatePresenter`](#json-aggregate-format).

- A chunk is keyed by the test case id (Playwright `test.id`), then by `TEST_CASE_PARENT` for the test itself or by the md5 of the step title path and start time for a step.
- `name` is the title path of the test joined by ` > `, or the title path of the step. `startMeasurement` and `endMeasurement` are Unix ms, the optional `startMeasurementOffset` and `endMeasurementOffset` the ms the observers took.
- Each of `startMetrics`, `stopMetrics` and `samplingMetrics` holds one `TargetMetric` **per observer and per CDP target**: `metric` with the output keys of that observer, plus the `id`, `type` (`page`, `iframe`, `worker`, ...), `title` and `url` of the target, and `snapshots` if the observer recorded any [snapshots](#snapshots). A `TargetMetric` can have an empty `metric` (`{}`), for example the `onStart` entry of `cpuProfiler`.

See the trimmed real example in the [Showcase](#jsonchunkpresenter-raw-data-export).

#### JSON aggregate format

`jsonAggregatePresenter` writes a single `ResultAccumulator` ([`aggregate.schema.json`](packages/playwright-performance-reporter/schemas/aggregate.schema.json), the same shape as a chunk, but one object instead of an array). All chunks of the same test case id and step id are merged:

- `startMetrics`, `stopMetrics` and `samplingMetrics` are concatenated in arrival order. Chunks are not cumulative, so nothing is duplicated.
- `startMeasurement` is the earliest and `endMeasurement` the latest measurement, each with its offset. A chunk sets the measurements it did not trigger to its creation time without an offset. These placeholders are only used if no chunk measured the value.
- `name` is kept from the first chunk.
- [`snapshots`](#snapshots) stay on their `TargetMetric`, so they appear under the test or step that recorded them.

This example is trimmed from the example run. Only one entry per metrics array and a few metric keys are shown:

```json
{
  "a30a6eba6312f6b87ea5-0d3741cd336b023b92f5": {
    "TEST_CASE_PARENT": {
      "name": " > chromium > example.spec.ts > Navigate GitHub profile tabs",
      "startMetrics": [],
      "stopMetrics": [],
      "samplingMetrics": [],
      "startMeasurement": 1792273008014,
      "startMeasurementOffset": 6,
      "endMeasurement": 1792273027473,
      "endMeasurementOffset": 6
    },
    "aed4b317b0f4cff9327170e3f49efebd": {
      "name": "Open profile",
      "startMetrics": [
        { "metric": { "Nodes": 307, "Documents": 3 }, "id": "977A53376712E4AAE330519F8E1F17E2", "type": "page" }
      ],
      "stopMetrics": [
        { "metric": { "Nodes": 2203, "Documents": 2 }, "id": "977A53376712E4AAE330519F8E1F17E2", "type": "page" }
      ],
      "samplingMetrics": [
        { "metric": { "totalNetworkRequests": 0, "totalNetworkTransferSize": 0, "totalNetworkDuration": 0, "networkActivities": [] }, "id": "977A53376712E4AAE330519F8E1F17E2", "type": "page" }
      ],
      "startMeasurement": 1792273009408,
      "startMeasurementOffset": 683,
      "endMeasurement": 1792273010401,
      "endMeasurementOffset": 8
    }
  }
}
```

The output is compact JSON unless `pretty: true` is set.

#### Timeline data format

`timelineDataPresenter` writes `TimelineDataPoint[]` ([`timeline-data.schema.json`](packages/playwright-performance-reporter/schemas/timeline-data.schema.json)). There is one point per test or step entry of each chunk that has numeric values. Strings and arrays are dropped. This example is trimmed from the example run:

```json
[
  {
    "labels": ["Nodes", "JSHeapUsedSize", "cpuProfileActiveTime", "largestContentfulPaint"],
    "name": " > chromium > example.spec.ts > Navigate GitHub profile tabs",
    "execution": "a30a6eba6312f6b87ea5-0d3741cd336b023b92f5",
    "timestamp": 1345,
    "values": [7951, 8311228, 974.427, 1380]
  }
]
```

`labels[i]` belongs to `values[i]`. `timestamp` is in ms since the first data point of the same `execution`.

#### Comparison report format

`comparisonPresenter` writes a `ComparisonReport` (`schemaVersion: 1`, [`comparison-report.schema.json`](packages/playwright-performance-reporter/schemas/comparison-report.schema.json)). Trimmed from the example run:

```json
{
  "schemaVersion": 1,
  "status": "ok",
  "message": "Compared 10 step(s) of the latest 3 run(s) to the median of 20 earlier run(s): 3 regressed, 0 improved, 7 mixed, 0 missing, 0 new.",
  "currentRun": {"id": "performance-run-2026-09-27T07-47-41.627Z", "file": "performance-run-2026-09-27T07-47-41.627Z.json", "startedAt": "2026-09-27T07:47:42.435Z"},
  "conditions": "unthrottled",
  "recentRuns": [{"id": "...", "file": "...", "startedAt": "..."}],
  "baselineRuns": [{"id": "...", "file": "...", "startedAt": "..."}],
  "excludedRuns": [],
  "settings": {"requiredMetrics": ["JSHeapUsedSize", "..."], "bandPercentile": 0.15, "recentRuns": 3, "baselineWindow": 20, "relativeThreshold": 0.1, "zScoreThreshold": 2, "minBaselineRuns": 3},
  "steps": [
    {
      "key": "a30a6eba6312f6b87ea5-0d3741cd336b023b92f5|Go to Repositories tab|0",
      "kind": "step",
      "name": " > chromium > example.spec.ts > Navigate GitHub profile tabs > Go to Repositories tab",
      "order": 2,
      "status": "mixed",
      "duration": {"status": "increased", "current": 5979, "baselineMedian": 5213, "absoluteChange": 766, "relativeChange": 0.147},
      "changes": [
        {
          "metric": "LayoutCount",
          "kind": "cumulative",
          "unit": "count",
          "status": "increased",
          "current": 12,
          "baselineMedian": 2,
          "baselineSpread": 0,
          "absoluteChange": 10,
          "relativeChange": 5,
          "recentRuns": 3,
          "baselineRuns": 20,
          "series": [{"runId": "performance-run-2026-09-26T10-57-06.958Z", "value": 1}]
        }
      ]
    }
  ]
}
```

| Field                | Values                                                                                                                         |
|----------------------|--------------------------------------------------------------------------------------------------------------------------------|
| `status`             | `ok`, `low-confidence` (fewer than `minBaselineRuns` baseline runs), `no-baseline`, `invalid-current-run` (missing `requiredMetrics`) |
| `conditions`         | Description of the throttling of the current run, e.g. `CPU 4x slowdown, network slow-4g (562.5 ms, 1474.56/675 kbit/s)`, or `unthrottled` |
| `steps[].status`     | `regressed` (only increases, or decreases of `performanceScore`), `improved` (only decreases, or increases of `performanceScore`), `mixed`, `unchanged`, `noisy` (only changes within the noise of the baseline), `new`, `missing` |
| `changes[].kind`     | `cumulative` (counters and durations, compared by growth within the step), `gauge` (point-in-time values, time-weighted mean), `total` (CPU profile and Web Vitals, compared as is) |
| `changes[].unit`     | `bytes`, `ms`, `s`, `count`, `score`                                                                                           |
| `signatures`         | Verdicts of the string signatures of every test and step, e.g. `{entityKey, entityName, metric: 'storeActions:sequence', status: 'changed', changes: ['added'], added: ['loadUser'], addedCount: 1, removed: [], removedCount: 0}`. `status` is `new`, `missing`, `unchanged` or `changed`; `changes` lists `added`, `removed`, `reordered`, `payloadChanged` and `sequenceChanged` (an `eventLogSignature` whose events could not be compared). A changed `eventLogSignature` also has `baselineFile` and `recentFile`, if written, and `firstDivergence: {index, baseline?, recent?, baselineLength, recentLength}` once both were read |
| `steps[].signatureChanges` | The verdicts of `signatures` of this step other than `unchanged`, informational only |

The full type is `ComparisonReport` in [`packages/presenters/src/comparison/comparison.interfaces.ts`](packages/presenters/src/comparison/comparison.interfaces.ts).

#### Statistics report format

`statisticsPresenter` writes a `StatisticsReport` (`schemaVersion: 1`, [`statistics-report.schema.json`](packages/playwright-performance-reporter/schemas/statistics-report.schema.json)) with the spread of every metric of every test and step across its executions, e.g. of `repeatEach`. Trimmed:

```json
{
  "schemaVersion": 1,
  "generatedAt": "2026-12-13T14:44:00.000Z",
  "percentiles": [0.5, 0.75, 0.95],
  "tests": [
    {
      "name": " > chromium > example.spec.ts > Navigate GitHub profile tabs",
      "executions": 3,
      "test": {"name": " > chromium > example.spec.ts > Navigate GitHub profile tabs", "occurrence": 0, "executions": 3, "metrics": {"entityDuration": {"count": 3, "min": 18904, "max": 19611, "mean": 19248, "mad": 312.8, "p50": 19229, "p75": 19420, "p95": 19573}}},
      "steps": [
        {
          "name": "Open profile",
          "occurrence": 0,
          "executions": 3,
          "metrics": {
            "entityDuration": {"count": 3, "min": 1712, "max": 1930, "mean": 1801, "mad": 95.4, "p50": 1761, "p75": 1845.5, "p95": 1913}
          }
        }
      ]
    }
  ]
}
```

| Field                         | Description                                                                                                       |
|-------------------------------|-------------------------------------------------------------------------------------------------------------------|
| `percentiles`                 | The `percentiles` option. Each becomes a key `p<percentile × 100>` of every metric, e.g. `p50`.                    |
| `tests[].test` / `steps[]`    | The test itself and each of its steps. `occurrence` counts steps of the same name within a test, from 0.           |
| `metrics[name]`               | `count`, `min`, `max`, `mean`, `mad` (scaled median absolute deviation) and the percentiles. `entityDuration` (ms) is always included. |

The full type is `StatisticsReport` in [`packages/presenters/src/statistics/statistics.interfaces.ts`](packages/presenters/src/statistics/statistics.interfaces.ts).

#### State comparison report format

`stateComparisonPresenter` writes a `StateComparisonReport` (`version: 1`, [`state-comparison-report.schema.json`](packages/playwright-performance-reporter/schemas/state-comparison-report.schema.json)) to `outputFile`. From the example run, whose baseline holds a seeded difference:

```json
{
  "version": 1,
  "failed": false,
  "baselineCreated": false,
  "baselineUpdated": false,
  "entries": {
    " > chromium > app-state.spec.ts > Check out :: Enable the new checkout": {
      "added": {},
      "removed": {},
      "changed": {
        "features.newCheckout": {
          "before": "false",
          "after": "true"
        }
      }
    }
  }
}
```

`added` and `removed` map a path to its value, `changed` to its value in the baseline (`before`) and in the run (`after`), each sorted by path. `baselineInvalid` is set with the reason when the baseline could not be used. The Markdown report next to it shows one line per path, with `(none)` for the missing side of an added or removed path:

```markdown
## App state comparison

1 test(s) or step(s) differ from the baseline.

###  \> chromium \> app-state.spec.ts \> Check out :: Enable the new checkout

- features.newCheckout: false → true
```

The baseline is `{"version": 1, "entries": {"<entry key>": {"<path>": "<value>"}}}`, with sorted keys, indented by two spaces and a trailing newline, so its diffs stay readable in a pull request. The types are in [`packages/presenters/src/state-comparison/state-comparison.interfaces.ts`](packages/presenters/src/state-comparison/state-comparison.interfaces.ts).

#### Compact run record format

Every file `<runFilePrefix>-<ISO time>.json` in `historyDir` is a `RunRecord` ([`run-record.schema.json`](packages/playwright-performance-reporter/schemas/run-record.schema.json)), a `RunSummary` with `version: 2` (`version`, not `schemaVersion` as in the comparison and statistics reports). It holds the condensed values of every test and step, but no raw samples, sampling arrays or trace payloads. Trimmed:

```json
{
  "version": 2,
  "id": "performance-run-2026-12-13T14-44-00.000Z",
  "file": "performance-run-2026-12-13T14-44-00.000Z.json",
  "startedAt": 1797172240000,
  "conditions": "unthrottled",
  "metadata": {"commit": "eb52763...", "branch": "main", "platform": "linux"},
  "entities": {
    "a30a6eba6312f6b87ea5-0d3741cd336b023b92f5|Open profile|0": {
      "key": "a30a6eba6312f6b87ea5-0d3741cd336b023b92f5|Open profile|0",
      "kind": "step",
      "testId": "a30a6eba6312f6b87ea5-0d3741cd336b023b92f5",
      "testName": " > chromium > example.spec.ts > Navigate GitHub profile tabs",
      "stepName": "Open profile",
      "order": 1,
      "duration": 1930,
      "metrics": {
        "largestContentfulPaint": {"kind": "total", "value": 1620, "lower": 1620, "median": 1620, "upper": 1620, "observations": 1}
      },
      "finalMetrics": {"largestContentfulPaint": [1620]},
      "attribution": {"lcp": {"element": "img.avatar", "url": "https://avatars.githubusercontent.com/..."}}
    }
  }
}
```

| Field                         | Description                                                                                                       |
|-------------------------------|-------------------------------------------------------------------------------------------------------------------|
| `version`                     | `2`. Records of other versions are not read: the records of version 1 are skipped once, a new baseline builds up.   |
| `conditions`                  | Throttling of the run, `unthrottled` without. Only runs under the same conditions are compared or form a baseline. |
| `shard`                       | `{current, total}` of a run with `--shard=current/total` (one-based), missing for an unsharded run and for the merge of the shards. Port mode only, see [Sharding](#sharding). |
| `partial`                     | `true` on a merge of shards that lacks some of them. Such a run is never a baseline.                              |
| `entities[key].metrics`       | Condensed value of every numeric metric within the test or step, as compared by the comparison report.             |
| `entities[key].finalMetrics`  | Numeric values of the final (`onStop`) measurements, one per target and execution, which budgets check.            |
| `entities[key].attribution` / `longAnimationFrameScripts` | Cause of the Web Vitals and the slowest scripts, if measured.                              |
| `entities[key].signatures`   | Latest string value of the signature metrics, `storeActions:sequence` with `storeActions:payloadDigest` and `eventLogSignature` with `eventLogFile`, if measured. The events themselves stay in the file. Optional, so records without it stay valid. |
| `entities[key].snapshots`     | Latest [snapshot](#snapshots) per target id (`default` without one) and name: `{<target>: {<name>: <JSON>}}`. Missing if none were recorded, as in records written before snapshots existed. |

The full type is `RunRecord` in [`packages/presenters/src/comparison/comparison.interfaces.ts`](packages/presenters/src/comparison/comparison.interfaces.ts).

### Extending

#### Custom observer

Implement `ChromiumMetricObserver`. `FirefoxMetricObserver` and `WebkitMetricObserver` exist too, but those browsers are not measured yet. Write your values into `accumulator`. `client` is a connected [`chrome-remote-interface`](https://github.com/cyrus-and/chrome-remote-interface) client for one target.

```ts
import {
  nativeChromiumPlugins,
  type CDP,
  type ChromiumMeasurePlugin,
  type ChromiumMetricObserver,
  type Metric,
} from 'playwright-performance-reporter';

export class DomElementCount implements ChromiumMetricObserver {
  public readonly name = 'domElementCount';
  // Runs before each measurement on each target, e.g. to enable CDP domains
  public readonly plugins: ChromiumMeasurePlugin[] = [nativeChromiumPlugins.performanceDomainPlugin];

  async onStart(accumulator: Metric, client: CDP.Client): Promise<void> {
    await this.measure(accumulator, client);
  }

  async onSampling(accumulator: Metric, client: CDP.Client): Promise<void> {
    await this.measure(accumulator, client);
  }

  async onStop(accumulator: Metric, client: CDP.Client): Promise<void> {
    await this.measure(accumulator, client);
  }

  private async measure(accumulator: Metric, client: CDP.Client): Promise<void> {
    const {result} = await client.Runtime.evaluate({
      expression: 'document.getElementsByTagName("*").length',
      returnByValue: true,
    });
    accumulator.domElementCount = Number(result.value);
  }
}
```

Register it like a native observer: `onTestStep: {metrics: [new DomElementCount()]}`. If an observer throws, its measurement for that target is skipped. Use [`all-performance-metrics.observer.ts`](packages/metrics-engine/src/browsers/chromium/observers/all-performance-metrics/all-performance-metrics.observer.ts) and [`cpu-profiler.observer.ts`](packages/metrics-engine/src/browsers/chromium/observers/cpu-profiler/cpu-profiler.observer.ts) as references.

#### Snapshots

Metrics are numbers and strings. App data such as a store state, an action list or a DOM summary goes into a snapshot instead: a named JSON value of a test or step, recorded by an observer through the third argument of `onStart`, `onSampling` and `onStop`, a `SnapshotRecorder`. Snapshots are off by default, as app state may hold secrets, tokens or personal data. Turn them on with `snapshots: {enabled: true}` and record only what may end up in reports and the CI cache.

```ts
import type {CDP, ChromiumMeasurePlugin, ChromiumMetricObserver, Metric, SnapshotRecorder} from 'playwright-performance-reporter';

export class PageSummary implements ChromiumMetricObserver {
  public readonly name = 'pageSummary';
  public readonly plugins: ChromiumMeasurePlugin[] = [];

  async onStart(): Promise<void> {}

  async onSampling(): Promise<void> {}

  async onStop(_accumulator: Metric, client: CDP.Client, snapshots: SnapshotRecorder): Promise<void> {
    const {result} = await client.Runtime.evaluate({
      expression: '({title: document.title, headings: [...document.querySelectorAll("h1, h2")].map(h => h.textContent)})',
      returnByValue: true,
    });
    snapshots.recordSnapshot('pageSummary', result.value);
  }
}
```

- **Values.** `recordSnapshot(name, value)` takes `unknown` and keeps it only if it is JSON (`Snapshot`): strings, finite numbers, booleans, `null`, arrays and plain objects, nested at most 64 levels. Functions, symbols, `bigint`, `undefined` (also nested), `NaN`, `Infinity`, cycles, `Map`, `Set`, `Date`, class instances and the keys `__proto__`, `constructor` and `prototype` are rejected. The value is copied, so changing it afterwards changes nothing.
- **Size.** A snapshot larger than `maxBytes` (65536 by default), counted in UTF-8 bytes of its JSON, is dropped.
- **Errors.** A dropped snapshot (no JSON, too large, an empty or reserved name) logs one warning with its name and target and never throws into the observer, so the metrics of the measurement stay.
- **Last wins.** Recording a name twice in one hook keeps the last value. Two observers using the same name are not told apart: the run record keeps the latest by measurement time.
- **Disabled.** The recorder is always passed, so observers call it without a check; while disabled it does nothing and no `snapshots` key appears anywhere. Observers with two parameters keep working.

Where they appear:

| Output | Content |
|---|---|
| [JSON chunk](#json-chunk-format) | `snapshots` of the `TargetMetric` of the observer, target and hook |
| [JSON aggregate](#json-aggregate-format) | The same, under the test or step that recorded them |
| [Compact run record](#compact-run-record-format) | `entities[key].snapshots`: the latest value per target and name across start, sampling and stop. Of `repeatEach` executions, the first one's snapshots are kept |

Budgets, comparison, Markdown summary, statistics, timeline, chart and waterfall ignore snapshots: their output is the same with or without them, and a snapshot named like a metric is not a metric. Records without `snapshots` stay valid, and the record `version` stays 2. A [merged sharded run](#sharding) keeps the snapshots of every shard. Only Chromium records snapshots, in port and fixture mode.

#### Custom presenter

Implement `PresenterWriter`. `write` is called for every chunk, `close` once when the run ends, and `delete` after `close` if the run failed and `deleteOnFailure` is `true`. The optional `onBudgetViolations(violations)`, `onBudgetSkipped(skipped)` and `onBudgetUnchecked(unchecked)` are called before `close` when `budgets` are configured, with an empty list if there is nothing to report. `BudgetUnchecked` has the `metric`, `namePattern` and `aggregate` of the rule and either `kind: 'unchecked'` with a `reason`, or `kind: 'partly-unchecked'` with `executions`, `uncheckedExecutions` and all affected `identities`, see [Unchecked rules](#unchecked-rules). The optional `resolveBudgetRules({rules, samples, condition})` resolves the baselines of [relative budgets](#relative-budgets) before they are evaluated; the reporter uses the first presenter that implements it, which is `comparisonPresenter` among the built-in ones.

```ts
import fs from 'node:fs';
import type {PresenterWriter, ResultAccumulator} from 'playwright-performance-reporter';

/** Writes one JSON line per chunk (NDJSON) */
export class NdjsonPresenter implements PresenterWriter {
  private readonly stream: fs.WriteStream;

  constructor(private readonly filePath: string) {
    this.stream = fs.createWriteStream(filePath, {flags: 'w'});
  }

  async write(content: ResultAccumulator): Promise<boolean> {
    return this.stream.write(`${JSON.stringify(content)}\n`);
  }

  async close(): Promise<boolean> {
    if (this.stream.writableEnded) {
      return true;
    }

    return new Promise(resolve => {
      this.stream.end(() => {
        resolve(true);
      });
    });
  }

  async delete(): Promise<boolean> {
    await this.close();
    fs.rmSync(this.filePath, {force: true});
    return true;
  }
}
```

Use it with `presenters: [new NdjsonPresenter('./performance.ndjson')]`. If any `close()` rejects, the reporter logs `Error writing report` and skips deletion.

### Browser support and limitations

| Browser  | Status                                                                                  |
|----------|-----------------------------------------------------------------------------------------|
| Chromium | Supported via CDP for projects with `defaultBrowserType: 'chromium'` that launch with `--remote-debugging-port`. |
| Firefox  | Accepted in `browsers`, but the client is a stub that returns no metrics.               |
| WebKit   | Accepted in `browsers`, but the client is a stub that returns no metrics.               |

- **One worker by default.** The reporter connects to one fixed debugging port, so run with `workers: 1` and `fullyParallel: false`, or use [`debuggingPort.perWorker`](#multiple-workers) with `perWorkerDebuggingPort`, or the [fixture mode](#fixture-mode).
- **Browser detection.** The reporter uses `project.use.defaultBrowserType` and `project.use.launchOptions.args`. `devices[...]` presets set `defaultBrowserType`. Without it, nothing is measured.
- **Asynchronous measurements.** Playwright does not wait for reporter hooks. The browser may already run the next action while metrics are fetched. `startMeasurementOffset` and `endMeasurementOffset` (ms) show how long a fetch took. High values mean the measurement drifted into later work.
- **Sharding.** In port mode, every shard writes the reports of its own tests; merge them with `playwright-performance-reporter merge`. Shards are grouped by `metadata.ciRunId`, which is detected on GitHub Actions and GitLab CI only. In fixture mode, use Playwright's blob reporter and `merge-reports`. See [Sharding](#sharding).
- **Hook order.** The reporter measures the hooks one after another, in the order Playwright calls them. A step starts measuring only after the previous step's `onStop` finished, so stateful observers like `cpuProfiler` don't overlap. Playwright closes the page right after the last step, so slow `onStop` observers of the last step, for example `cpuProfiler`, can miss it.
- **Steps.** By default only `test.step()` is measured. Playwright API calls, `expect`, fixtures and hooks can be selected with [`steps`](#measuring-without-teststep).
- **Units.** `allPerformanceMetrics` reports durations in **seconds** (Chromium's convention). `cpuProfile*`, `webVitals`, `longTasks` and `networkActivity` durations are in **milliseconds**.
- **Viewing HTML reports.** `chartPresenter` and `comparisonPresenter` embed Chart.js, so the reports work offline and in artifact viewers with a strict Content Security Policy. Each report is about 210 kB larger for it. With `inlineAssets: false` they load the installed Chart.js version from `cdn.jsdelivr.net` instead.

### Troubleshooting / FAQ

**Log says `Port for Chromium not found. Metrics fetch will not work!`**
Add `'--remote-debugging-port=<port>'` to `use.launchOptions.args` of the project. The reporter falls back to `9222`.

**The output only contains empty `startMetrics` / `stopMetrics`.**
Check four things:
- The project uses a `devices[...]` preset, or sets `defaultBrowserType: 'chromium'`.
- The port argument is present.
- Only one worker runs.
- Observers are configured under `browsers.chromium`.

Empty `onTest` start and stop entries are expected. At test begin the page may not exist yet, and at test end it is already closed. Use `onTestStep` and `sampling` instead.

**No step entries.**
By default only `test.step()` blocks are measured. Wrap the interesting parts of your test in steps, or select Playwright API steps like navigations with [`steps`](#measuring-without-teststep).

**No entry for a `captureState` mark.**
Marks are measured only in the [fixture mode](#capturing-the-state-at-a-point) with Chromium. Check that the call is awaited and that its name matches `steps.titlePattern`.

**`MaxListenersExceededWarning` in the console.**
Set `maxListeners` in `Options`, for example to `20`, or to `0` for no limit.

**`ENOENT` when the reporter starts.**
`outputDir` of `timelineDataPresenter` or `chartPresenter` does not exist. Create it first. `jsonChunkPresenter` logs the same error with the first measurement and the run goes on without its report, `jsonAggregatePresenter` reports it when it is closed at the end of the run.

**Comparison report says `invalid-current-run`.**
The run lacks one of the `requiredMetrics`. Add `allPerformanceMetrics`, `networkActivity` and `cpuProfiler`, or set `requiredMetrics` to metrics you collect.

**Comparison report says `no-baseline` or `low-confidence`.**
Expected for the first runs. Keep `historyDir` between runs, on CI with a [`historyStore`](#history-store), and run at least `minBaselineRuns + 1` times. Four runs with the defaults.

**My files disappear after a failed run.**
`deleteOnFailure: true` deletes all presenter output when the run status is not `passed`. For `comparisonPresenter`, this includes the compact record of the current run.

**A relative budget is skipped with `has 0 of 3 required baseline run(s)`.**
Expected for the first runs, as the compact history starts empty. Keep `historyDir` between runs, on CI with a [`historyStore`](#history-store), and check that `comparisonPresenter` is one of the `presenters` and the runs use the same [conditions](#conditions).

**Warning `Failed to pull the comparison history` or `Failed to push the comparison history`.**
The `historyStore` failed, and the run went on without it: after a failed pull on the local files of `historyDir`, after a failed push without updating the remote copy. With `gitBranchHistoryStore`, the warning names the git command and its error. A rejected push usually means the job can't write to the repository: grant `contents: write`, or skip the push where it is expected, e.g. on pull requests from forks.

**The summary of a sharded run only lists some tests.**
Every shard reports its own tests. Merge the outputs of all shards with `npx playwright-performance-reporter merge <dir...>`, see [Sharding](#sharding).

**The merge fails with `missing-shard` or `duplicate-shard`.**
Pass the output folder of every shard exactly once. A rerun of one shard keeps the CI run id, so merge only its latest output. `--allow-partial` merges without the missing shards, and the merged run never becomes a baseline.

**`excludedRuns` lists `Shard group 1/3 incomplete` or `Shard record without ciRunId cannot be grouped`.**
Shard records reached `historyDir` without the other shards of their run, or without `metadata.ciRunId`. Keep only the merged records in the history the comparison reads, and set `metadata.ciRunId` outside GitHub Actions and GitLab CI.

**Heap values jump a lot.**
Pass `{triggerGarbageCollectionOnObserve: true}` to the heap observers. Consider the V8 flags used in the example: `--js-flags="--predictable-gc-schedule --gc-interval=250"`.

### Agent skill

The package ships an [Agent Skill](https://agentskills.io) in [`skills/playwright-performance-reporter/`](packages/playwright-performance-reporter/skills/playwright-performance-reporter/SKILL.md), so coding agents know what the reporter can do in the installed version and how to use it:

- **What is possible**: a map from goals (Web Vitals and their cause, blocking scripts, network and HAR, memory leaks, API timing, budgets, regressions across runs, ...) to observers, options and presenters, the three modes and the rules that keep the numbers right.
- **References**: every observer with its keys, units and cost, budgets, conditions and the score, every presenter with its file format and ready-made queries of the reports and the history.
- **Investigating**: from a failing pipeline over the history to the commit and the cause of a budget violation or regression, and which observer adds the missing evidence.

Agents that support skills load it from their skills folder. A symlink keeps it in sync with the installed version, e.g. for Claude Code:

```bash
mkdir -p .claude/skills
ln -s ../../node_modules/playwright-performance-reporter/skills/playwright-performance-reporter .claude/skills/playwright-performance-reporter
```

Other agents can be pointed at `node_modules/playwright-performance-reporter/skills/playwright-performance-reporter/SKILL.md`, e.g. from their `AGENTS.md`.

## Catching weak tests

A test can pass without proving anything: it asserts nothing, waits for a fixed time, or passes only on a retry. A lint plugin and two Playwright options catch these tests in CI. They work in Playwright projects with or without the packages of this repository.

Install ESLint with [`eslint-plugin-playwright`](https://github.com/mskelton/eslint-plugin-playwright) and a parser for TypeScript:

```bash
npm install --save-dev eslint eslint-plugin-playwright @typescript-eslint/parser typescript
```

The install fails with `ERESOLVE` in a project on TypeScript 6.1 or later, including 7.x, because `@typescript-eslint/parser` 8.77 supports only TypeScript 4.8.4 to 6.0.

Apply the recommended rules to your test files only. Change `files` if your tests are not in `tests/`:

```js
// eslint.config.mjs
import typescriptParser from '@typescript-eslint/parser';
import playwright from 'eslint-plugin-playwright';

const files = ['tests/**/*.ts'];

export default [
  {files, languageOptions: {parser: typescriptParser}},
  {...playwright.configs['flat/recommended'], files},
];
```

Add these options to your Playwright config:

```ts
// playwright.config.ts
import {defineConfig} from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  forbidOnly: !!process.env.CI,
  failOnFlakyTests: !!process.env.CI, // Playwright 1.52 or later
  retries: process.env.CI ? 2 : 0,
});
```

- [`forbidOnly`](https://playwright.dev/docs/api/class-testconfig#test-config-forbid-only) fails the run when a `test.only` is left in the code.
- [`failOnFlakyTests`](https://playwright.dev/docs/api/class-testconfig#test-config-fail-on-flaky-tests) fails the run when a test fails first and passes on a retry. It needs `retries` above 0, because Playwright detects a flaky test only by retrying it.

Run both in CI, and make both required checks:

```bash
npx eslint tests --max-warnings 0
npx playwright test
```

Keep `--max-warnings 0`. The recommended rules report a focused test or a missing `await` as an error, but a test without an assertion (`expect-expect`), a conditional `expect`, `waitForTimeout`, a skipped test, and `{ force: true }` only as warnings, and ESLint exits with 0 on warnings.

## Development

Contributors and AI agents start with [`AGENTS.md`](AGENTS.md). It covers the code conventions, the `example/` simulation and the e2e suite.

### Repository layout

```text
packages/
  core/tsdown.options.ts          # the tsdown options shared by the published packages with one entry point, `@test-metrics/core/tsdown-options`
  core/src/
    types/                        # <topic>.interfaces.ts and <topic>.consts.ts: Options building blocks, MetricObserver, PerformanceMetrics, ResultAccumulator
    helpers/{performance,network,platform}/<helper>/ # shared helpers, free of Playwright and the DevTools protocol, e.g. performance/heap-snapshot (parse, walk and diff heap snapshots)
    fixtures.ts                   # test doubles of core, `@test-metrics/core/fixtures`
  metrics-engine/src/
    types/                        # options.interfaces.ts (Options), options.consts.ts (defaultOptions), browser clients and the browser specific observer types
    browsers/browser.interfaces.ts # BrowserClient, the contract of every browser client
    browsers/chromium/chromium.client.ts # CDP connection, target discovery, plugin execution
    browsers/chromium/chromium-session.client.ts # chrome-remote-interface style client on Playwright CDP sessions
    browsers/chromium/observers/  # native observers, one folder each: <name>/<name>.observer.ts, its types in <name>.interfaces.ts, constants and spec next to it (register new ones in observers.consts.ts)
    browsers/chromium/plugins/    # CDP domain plugins, one folder each: <name>/<name>.plugin.ts with its constants and spec (register in plugins.consts.ts)
    browsers/{firefox,webkit}/    # stub clients, firefox.client.ts and webkit.client.ts
    helpers/{performance,network}/<helper>/ # heap-snapshot (take the heap snapshots of a target one after another; core parses and diffs them), snapshot (check, size and record observer snapshots), page-evaluation (an object read from the page with Runtime.evaluate), request-source (recorded requests per recording target)
    engines/metrics.engine.ts     # selects the browser client
    fixtures.ts                   # test doubles of the engine, `@test-metrics/metrics-engine/fixtures`
  presenters/src/                 # json-chunk/, json-aggregate/, timeline-data/, chart/, comparison/, ..., each with its <name>.presenter.ts (register in presenters.consts.ts)
    helpers/performance/<helper>/ # summarize-run, summarize-metric, classify-metric and merge-repeats (condense a run), run-record (the compact record of a run), merge-runs (merge and group the shard records of a run), compare-runs, comparison-baseline, metrics-summary, format-metric-value
    helpers/platform/<helper>/    # html-assets (Chart.js embedding of the HTML reports), escape-html, run-history (reads the compact run records of the history and groups shard records)
  playwright-performance-reporter/
    README.md, LICENSE            # the npm page of the reporter and its license, published with lib/
    skills/playwright-performance-reporter/ # the agent skill, SKILL.md and references/, published with lib/
    src/index.ts                  # public exports: default reporter, nativeChromiumObservers, nativeChromiumPlugins, nativePresenters, types
    src/reporter/playwright.reporter.ts # Playwright Reporter: adapts the hooks of Playwright to the measurements, budgets and presenters
    src/helpers/performance/      # page-score, hook-measurement, budget-samples, budget-resolution and sampled-chunk, the pure parts of the reporter; budget-ledger keeps and evaluates the budget samples of the run
    src/helpers/platform/         # test-case, test-step and step-selection from Playwright's TestCase and TestStep; hook-queue, sampling-timers, presenter-calls (default presenters, writing, closing), budget-log, debugging-port, browser-conditions, worker-measurements; merge-shards and merge-shards-error (`mergeShards`, `MergeShardsError`), merge-cli (`parseMergeArguments`, exit codes, usage) and merge-bin (the entry point of the `playwright-performance-reporter` bin)
    src/worker/<extension>/       # `playwright-performance-reporter/worker` (worker/index.ts): per-worker-debugging-port/, with-performance/, each with its <extension>.extension.ts
    src/collectors/<collector>/   # `mode: 'fixture'`: performance/performance.collector.ts measures a test inside its worker via a worker local reporter, request/request.collector.ts records its requests
    src/types/                    # attachments.consts.ts: the attachment that carries the measurements of a worker
    src/schemas/schemas.spec.ts   # validates the real output of the presenters against the committed schemas
    schemas/                      # the JSON Schemas of the JSON outputs, generated by `pnpm run schemas`, published with lib/
    lib/                          # build output (tsdown): index, worker/, cli.js (the bin) and the shared chunks/
  playwright-heap-analysis/
    README.md, LICENSE            # the documentation of the package and its license, published with lib/
    src/index.ts                  # public exports: expectNoRetainedObjects, RetentionCheckOptions, RetentionCheckResult
    src/helpers/performance/      # class-name (names of heap nodes that are safe to print), retention-verdict (count, compare and format what two snapshots retain)
    src/helpers/platform/         # capture (stream snapshots into files and read them back), check (the sequence of a check)
    e2e/                          # e2e.mjs runs heap.spec.ts on pages/ against the tarball with scripts/packed-e2e.mjs, check-results.mjs judges the run
    lib/                          # build output (tsdown)
  playwright-clean-run/
    README.md, LICENSE            # the documentation of the package and its license, published with lib/
    src/index.ts                  # public exports: test, CleanRunOptions, CleanRunTestOptions
    src/worker/clean-run/         # clean-run.extension.ts: the option `cleanRun` and the auto fixture that judges a test once it has ended
    src/collectors/clean-run/     # clean-run.collector.ts: records what the pages of a context do wrong, masked on arrival
    src/helpers/performance/      # mask (URLs and messages without secrets and ids), clean-run-entry (sort, dedupe, guard), clean-run-verdict (judge a run, describe the failure), ignore (check and apply the patterns)
    src/helpers/platform/         # baseline (path, update mode, read, write and delete)
    e2e/                          # e2e.mjs runs clean-run.spec.ts, then accept*.spec.ts several times, on pages/ against the tarball; check-results.mjs judges the tests, check-baselines.mjs the baselines they leave; tsconfig.json only serves the type-aware rules of xo
    lib/                          # build output (tsdown)
scripts/                          # plain Node scripts: the version check of the release, the schema generator (generate-schemas.mjs), the check of the package boundaries, the e2e suite of the reporter (e2e.mjs) and the runner of the e2e suites of the other published packages (packed-e2e.mjs)
example/                          # runnable Playwright projects using the built reporter (a workspace member), also the e2e suite
docs/images/                      # README screenshots
```

### Commands

Run them from the repository root. The workspace uses [pnpm](https://pnpm.io/) (the version is pinned in `packageManager` of `package.json`, `corepack enable` provides it) and [Turborepo](https://turborepo.com/): `build`, `lint`, `typecheck`, `test:unit` and `test:e2e` run through `turbo`, which replays a task from its local cache (`.turbo/`) while neither its inputs nor its config files (`tsconfig.json`, `xo.config.ts`, ...) changed. The `*:root` scripts hold the commands turbo runs.

| Command                        | Purpose                                                         |
|--------------------------------|-----------------------------------------------------------------|
| `pnpm install`                 | Install dependencies and link the workspace packages and `example/` (CI: `--frozen-lockfile`) |
| `pnpm run build`               | Bundle the published packages into their `lib/` (tsdown), `packages/playwright-performance-reporter/lib/`, `packages/playwright-heap-analysis/lib/` and `packages/playwright-clean-run/lib/` |
| `pnpm run schemas`             | Regenerate the JSON Schemas in `packages/playwright-performance-reporter/schemas/` from the output types (`scripts/generate-schemas.mjs`, ts-json-schema-generator). Run it after changing an output type, or `pnpm run test:unit` fails on the stale schema; a breaking change gets a new `<name>.v2.schema.json` next to the old file |
| `pnpm run typecheck`           | `tsc --noEmit` over all packages and their specs, `strict` plus `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes` (`tsconfig.json`) |
| `pnpm test`                    | `test:unit`, then `test:e2e`                                    |
| `pnpm run test:unit`           | Vitest with coverage (`vitest.config.ts`), then the specs of `scripts/` and `packages/*/e2e/` (`node --test`), one of which checks the zones of this repository like `pnpm run lint`; `pnpm run test:watch` runs Vitest in watch mode |
| `pnpm run test:e2e`            | Pack the reporter, install the tarball with the reporter's `@playwright/test` into `example/.e2e/` and run the example configs (needs network, never cached). It validates the JSON reports and history records of every config and of the merged shards against the schemas of the packed tarball. `playwright.budget-failure.config.ts` passes only if its static and relative budgets fail the run while its test passes, and `playwright.budget-unchecked.config.ts` only if its unchecked rule does. `playwright.budget-partial.config.ts` and `playwright.budget-clean.config.ts` have to pass, the first with the notice of its partly unchecked rule, the second without any message about an unchecked rule. `playwright.shard.config.ts` runs as `--shard=1/2` and `--shard=2/2`, is merged by the packed `playwright-performance-reporter merge`, and passes only if the merge has every test of both shards, and `playwright.history-store.config.ts` only if its second run, without the local history, finds the first as its baseline. `playwright.app-state.config.ts` passes only if its report shows the seeded change of `features.newCheckout`. The main config has to write `event-logs/step*.json` files of `{kind, text}` entries that together hold all four kinds. Then runs the e2e suites of `playwright-heap-analysis` and `playwright-clean-run`, see the next rows |
| `pnpm --filter playwright-heap-analysis run test:e2e` | Pack `playwright-heap-analysis`, install the tarball into a temporary folder outside the workspace and run `e2e/heap.spec.ts` there: the seeded leaks and the reload have to fail for the stated reason, all other cases have to pass and leave no snapshot unless they keep it. Flags: `--repeat-each=<n>`, `--playwright-version=<version>` (or `latest`) and `--with-deps`. A failed run keeps its folder, with the snapshots of the checks that failed or keep them |
| `pnpm --filter playwright-clean-run run test:e2e` | Pack `playwright-clean-run`, install the tarball into a temporary folder outside the workspace and run `e2e/clean-run.spec.ts` there, then `e2e/accept*.spec.ts` five times: with `--update-snapshots`, updating with `CI` set, updating, comparing, and updating once the page is fixed. Each seeded page has to fail with exactly the expected message, all others have to pass, the baselines have to be the expected ones, and no message, output or baseline may hold a secret of the page. It has the same flags, and a failed run keeps its folder |
| `pnpm run test:matrix`         | The e2e suite of the reporter, without those of the other published packages, against Playwright 1.50.0, 1.58.2 and the latest 1.x, as the `e2e` workflow does |
| `pnpm run lint`                | oxlint (`.oxlintrc.json`: correctness and suspicious rules), then xo (style and type-aware rules) on `packages/` and `scripts/`. xo **applies fixes** (`--fix`). Then `scripts/check-boundaries.mjs` fails on a zone without a rule, a package without a zone, and a published package missing from `publicPackages` or `bannedDependencies` in `.fallowrc.json`. The pre-commit hook runs oxlint, then Fallow on the staged files |
| `pnpm exec fallow --config .fallowrc.json` | [Fallow](#fallow) as in CI, after `pnpm run test:unit` for the coverage: unused files, exports, types, members and dependencies, unresolved imports, import cycles, imports against the package boundaries, Playwright or a published package in a private package, complex functions and duplication above 3.2% across the workspace fail. `pnpm exec fallow health --config .fallowrc.json --min-score 95` checks the health score as CI does, `pnpm exec fallow dead-code --fail-on-issues` the dead-code checks only, as the pre-commit hook does |
| `cd example && pnpm run test`  | Build the reporter and run the example suite. Writes `example/example-*.json` / `.html` and `example/performance-history/` |
| `cd example && pnpm run test:budget-failure` | Build the reporter and run a passing test whose budgets always fail the run, so it exits with 1. Compares against the baseline runs committed in `example/tests-budget-failure/performance-baseline/` |
| `cd example && pnpm run test:budget-unchecked` | Build the reporter and run a passing test whose only budget rule checks nothing, which fails the run with `onUnchecked: 'fail'`, so it exits with 1 |
| `cd example && pnpm run test:budget-partial`, `test:budget-clean` | Build the reporter and run a budget rule that checks one of two executions, or rules that check everything, both with `onUnchecked: 'fail'` and exit code 0 |
| `cd example && pnpm run test:app-state` | Build the reporter and compare the app state of a test with the baseline committed in `example/tests-app-state/state-baseline.json`, which holds one seeded difference |
| `cd example && pnpm run test:shard && pnpm run merge:shard` | Build the reporter, run the shard example as `--shard=1/2` and `--shard=2/2` into `example/shard-output/shard-<n>/` (`SHARD_OUTPUT_DIR`, the `ciRunId` from `SHARD_RUN_ID`), then merge them into `example/shard-output/merged/` against `example/performance-history-shard/` |
| `cd example && pnpm run record:budget-failure` | Record a new baseline run of the budget failure example into `example/tests-budget-failure/performance-baseline/`, keeping the latest three. Run it three times |

### CI and dependencies

- `pr.yml` runs on Node 22.x and 24.x, both required checks of `main` (`build (22.x)`, `build (24.x)`): install from the frozen lockfile, build, oxlint and xo in check mode, a non-blocking pilot of oxlint's type-aware rules, typecheck, and the unit tests with coverage for codecov. Its separate `Fallow` job, a required check of `main`, runs the unit tests for their coverage, then `pnpm exec fallow --config .fallowrc.json` and `pnpm exec fallow health --config .fallowrc.json --min-score 95` once, on Node 22.x, with read-only access to the repository.
- `e2e.yml` runs the e2e matrix of the reporter, `release.yml` the manual release, both on Node 22.x. The e2e suites of `playwright-heap-analysis` and `playwright-clean-run` run in no pull request check, only in `release.yml`, whose `pnpm test` includes them: run them yourself after a change to the package, to `scripts/packed-e2e.mjs` or to what the package uses of `core` (the snapshot parser; the secret pattern, `normalizeEventUrl`, `md5` and `Logger`). GitHub sets `CI` in every job; the shared runner removes it and `UPDATE_CLEAN_RUN_BASELINE` from the environment of the tests, so only the runs that need them have them.
- Weekly: Dependabot (`.github/dependabot.yml`) opens grouped update pull requests for npm and GitHub Actions, `audit.yml` fails on a high or critical advisory of a production dependency (`pnpm audit --prod --audit-level=high`), and CodeQL scans the sources.

### Fallow

[Fallow](https://fallow.tools/docs/) (pinned to an exact version in `package.json`) checks the module graph of the whole workspace for what oxlint and xo cannot see file by file. These findings, the rules set to `error` in `.fallowrc.json`, fail `pnpm exec fallow --config .fallowrc.json` in CI; all but complexity also fail `pnpm exec fallow dead-code --fail-on-issues` before a commit:

- unresolved imports, unlisted dependencies and binaries, unused dependencies and devDependencies;
- unused files, exports, types, and enum, class and namespace members;
- import cycles: circular dependencies, re-export cycles and cycles between the workspace packages;
- package boundaries: an import that the `boundaries` rules do not allow, a file under `packages/` in no zone, and Playwright or a published package in a private package, imported or declared (`bannedDependencies`). The ban names the published package because, once its gitignored `lib/` is built, Fallow may resolve the import to it and miss the boundary;
- suppression comments without a reason or that no longer match a finding;
- complex functions: cyclomatic complexity of 20 or more, cognitive complexity of 15 or more, or a CRAP score (complexity weighed against the untested share of the function) of 30 or more. The CRAP score reads the coverage of the unit tests (`health.coverage`), so run `pnpm run test:unit` first; without `coverage/coverage-final.json`, Fallow fails with exit 2 instead of estimating it. Split a complex function into smaller ones, and test a function with a high CRAP score;
- duplication above 3.2% of the lines (`duplicates.threshold`, just above the 3.17% measured when it was set). `pnpm exec fallow dupes --config .fallowrc.json` lists the clone groups; remove a clone rather than raise the threshold;
- a health score below 95 (`fallow health --min-score 95`, a separate step of the CI job). The score is 100 minus penalties, here mostly for functions over 60 lines and for coupling. The specs (`*.spec.ts`, `*.spec.mjs`) are left out of the complexity checks and the score (`health.ignore`), as their `describe()` blocks are long by design; dead code is still checked in them.

Its other dead-code checks are off, as `--fail-on-issues` fails on warnings too. CI runs every analysis of the bare `fallow` command against the configuration: dead code, complexity (`fallow health`) and duplication (`fallow dupes`), which fails above the threshold; the clone groups below it are only reported, as CI runs without `--fail-on-issues`.

- **Configuration**: `.fallowrc.json` at the root, plain JSON without comments. Fallow finds the workspace packages through `pnpm-workspace.yaml` and the entry points through its plugins (Vitest, Playwright, tsdown, the scripts of `package.json` and the workflows) and the `exports` of each `package.json`, resolved with the `@test-metrics/source` condition. The reporter, `playwright-heap-analysis` and `playwright-clean-run` are public packages (`publicPackages`), so their exports and the members of their exported classes count as used; the exports of the private packages need an importer. Generated output (`lib/`, coverage, `.turbo/`, the reports of `example/`, `example/.e2e/`) is gitignored, which Fallow honors. Fallow also skips every `coverage/` folder by default, so the negated `ignorePatterns` entry `!packages/*/src/browsers/*/observers/coverage/**` brings the coverage observer back into the analysis; without it the observer's imports go unseen and its helper is reported as unused. There is no baseline: the repository has no findings.
- **A finding**: remove what is unused. Before you delete a file, export or dependency that may be loaded dynamically or used outside the repository, check it with `pnpm exec fallow dead-code --trace <file>:<export>`, `--trace-file <file>` or `--trace-dependency <name>`, and with the build and the e2e suite. Review what `fallow fix --dry-run` proposes instead of applying it blindly.
- **A false positive** of the whole repository, e.g. a framework that calls a member by name, is fixed in `.fallowrc.json`, narrowly. A single intentional exception gets an inline `// fallow-ignore-next-line <rule> -- <reason>`; the reason is required. Never ignore a whole source, test or example folder; the only exception is `health.ignore` for the specs.
- **Exit status**: 0 no findings of a rule set to `error`, 1 such findings, 2 a tool, configuration or execution failure, including a missing or invalid `.fallowrc.json` (CI passes it with `--config` rather than relying on discovery). The CI job keeps the status and annotates 1 as findings and anything else as a failure of Fallow.
- **Gate**: the `Fallow` job of `pr.yml` is a required status check of the `main protect` ruleset, so a pull request merges only once it passes.
- **Pre-commit**: `.husky/pre-commit` runs oxlint, then `fallow dead-code --fail-on-issues` limited to the findings in the staged `.ts` and `.mjs` files (`--file`). Fallow analyzes the working tree, not the staged content, and builds the whole graph, so findings that only show in another file, like an unused dependency, are left to CI. Both run from `node_modules/.bin` instead of `pnpm exec`, which alone takes about half a second. The complete hook on three staged files took 0.51 to 0.55 s (0.54 to 0.60 s with a cold Fallow cache), against 0.60 to 0.84 s for oxlint alone through `pnpm exec` before (7 interleaved runs each, `git hook run pre-commit`).

### Adding a package

A published package inlines the private packages it uses and never depends on another published one. Published packages are versioned independently: `playwright-performance-reporter` keeps its `v<version>` tags, every other one is tagged `<name>@<version>`.

1. Create `packages/<name>/` with a `package.json`.
   - **Private**: set `"private": true` and export the source under the `@test-metrics/source` condition, like `packages/core/`. Only private packages have this condition; a published one exports its built `lib/`.
   - **Published**: copy the shape of `packages/playwright-heap-analysis/`, which has one entry point; the reporter also has a bin, schemas and an agent skill:
     - `"version": "0.0.0"`, `exports` into `lib/`, `files`, `engines` (`"node": ">=22"`) and the script `"build": "tsdown"`, without which `pnpm run build` skips the package;
     - the private packages as `devDependencies` (`workspace:*`), and the runtime dependencies of their inlined code as `dependencies`: `onlyBundle: []` in the shared tsdown options fails the build on one that is not declared;
     - `@playwright/test`, if it uses it, as a peer dependency (`>=1.50.0 <2.0.0`), so it shares the instance of the tests, and as a `devDependency`, next to `tsdown` and `vitest`;
     - `tsdown.config.ts`, which passes `publishedPackageOptions` of `@test-metrics/core/tsdown-options` (`packages/core/tsdown.options.ts`) to `defineConfig`, with its own `entry` if it has more than `src/index.ts`, and `tsconfig.build.json`, whose `include` lists the sources of the inlined packages and whose `exclude` lists the specs and fixtures of all of them;
     - its own `README.md` and `LICENSE`.
2. Put the specs next to the sources. The root `tsconfig.json` and `vitest.config.ts` already include `packages/*/src`, so they need no change. `pnpm run typecheck` covers the specs, but not `e2e/`.
3. In `.fallowrc.json`, add a zone for `packages/<name>/**` to `boundaries.zones` and a rule with the zones it may import to `boundaries.rules`, including `metrics-engine-tests` if its specs use the fixtures of `metrics-engine`. Without a zone Fallow fails; without a rule the zone may import everything, which only `scripts/check-boundaries.mjs` reports. It runs in `pnpm run lint`, and its spec checks the repository in `pnpm run test:unit` and so in CI. It also fails on a package without a zone for exactly `packages/<name>/**`. The first matching zone wins, so a narrower zone like `metrics-engine-tests` comes before the one of its package.
4. Published: add the name to `publicPackages`, its zone to no `allow` list, and an entry with its name to `bannedDependencies` whose `zones` are all others; add its own zone to the entries of the other published packages. `scripts/check-boundaries.mjs` fails if the name is missing from `publicPackages` or has no entry in `bannedDependencies`, but it does not check the `zones` lists: go through every entry by hand, as a zone missing there is reported by nothing. Leave its zone out of the `@playwright/*`, `playwright` and `playwright-core` entries if it uses Playwright. Private: add its zone to the `zones` of every `bannedDependencies` entry, and to the `allow` list of the packages that use it.
5. Published: give the package its own e2e suite, like `packages/playwright-heap-analysis/e2e/`; don't extend `scripts/e2e.mjs`:
   - keep it in `packages/<name>/e2e/`, outside `src/`, whose file roles don't fit it, and outside `files`;
   - call `runPackedE2e` of `scripts/packed-e2e.mjs` in its `e2e.mjs`. It builds and packs the package and installs the tarball and Playwright into a folder outside the workspace, or the imports would resolve to the sources, and fails on a private import in the installed package and on a run without a result. `runs` takes several runs with their own arguments and environment;
   - write the JSON report of its `playwright.config.ts` to `results.json`, which the runner reads;
   - list in `testFiles` what the tests need, without the `tsconfig.json` of `e2e/`, which Playwright would apply;
   - add that `tsconfig.json` if the tests import the package by its name, with `paths` to `../src/index.ts`, as the type-aware rules of xo find no types without a build;
   - judge the run with a script that has a spec (`e2e/*.spec.mjs`), which the root script `test:scripts` picks up. It has to count the runs of each case, as a skipped test is a result as well;
   - run it with the script `test:e2e` of the package, and add that to the root script `test:e2e:root`. `release.yml` runs it from then on through `pnpm test`, and with `CI` set, `e2e.yml` does not.
6. Run `pnpm install` and commit the changed `pnpm-lock.yaml`, as CI installs with `--frozen-lockfile`. Then run `pnpm exec fallow list --boundaries` to check that the zone holds the files and has its rule, and the checks under [Commands](#commands).
7. Add the package to [Packages](#packages), [Repository layout](#repository-layout) and `AGENTS.md`.

`release.yml`, `scripts/check-version.mjs` (it reads only `v*` tags) and `e2e.yml` cover only `playwright-performance-reporter`. Extend all three before the first release of another published package, `playwright-heap-analysis` and `playwright-clean-run` included.

### Conventions

- Commits follow [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `docs:`, ...), scoped by package or area, e.g. `feat(observers): ...`, `refactor(metrics-engine): ...` or `test(e2e): ...`.
- New observers and presenters need an entry in their registry map (`observers.consts.ts`, `plugins.consts.ts`, `presenters.consts.ts`), a spec next to them (`*.spec.ts`), and a row in the tables of this README.
- The file layout rules (specs, fixtures, helpers, types and constants, imports between packages) are in [`AGENTS.md`](AGENTS.md#code-conventions). Every file under `packages/*/src` has a role from the closed list in [File roles](AGENTS.md#file-roles) (`.observer.ts`, `.helpers.ts`, `.consts.ts`, `.guards.ts`, ...), which `pnpm run lint` enforces: its name, folder, class name and the statements it may contain. Lint also enforces the code rules listed in [`AGENTS.md`](AGENTS.md#commands): no empty `catch`, no `console` outside the logger, no type assertions in production code, named numbers, at most 3 parameters and 500 lines of code per source file, and more.

### Releasing

Releases are started by hand. The `Release` workflow (`workflow_dispatch`) takes the version, checks it with `node scripts/check-version.mjs <version>` (valid semver, above the newest `v*` tag, not on npm yet), then builds, tests, publishes `playwright-performance-reporter` to npm, tags `v<version>` and creates the GitHub release. It publishes no other package: `playwright-heap-analysis` and `playwright-clean-run` are not released yet, see the end of [Adding a package](#adding-a-package), but their e2e suites have to pass in it. Merging to `main` publishes nothing. The published package carries its own [README](packages/playwright-performance-reporter/README.md) (install, `playwright.config.ts` usage, options, links to this README), a copy of the LICENSE and the [agent skill](#agent-skill); keep them in sync with this README and the root LICENSE.

## License

[MIT](LICENSE)
