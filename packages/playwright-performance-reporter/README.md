# playwright-performance-reporter

[![version](https://img.shields.io/npm/v/playwright-performance-reporter.svg?style=flat-square)](https://www.npmjs.com/package/playwright-performance-reporter)

> A Playwright reporter that collects performance metrics from the browser dev tools (Chrome DevTools Protocol) while your tests run, and writes them as JSON, interactive HTML charts and run-over-run regression reports.

- **No test instrumentation.** Metrics are collected per `test()` and per `test.step()`.
- **Built-in observers.** JS heap, CDP performance counters, CPU profiles, Web Vitals, navigation timing, long tasks, long animation frames, User Timing, store actions of Redux DevTools stores, network activity with HAR export, the ordered console, error, navigation and request events, Chrome traces, heap snapshots, memory leak detection and unused JS and CSS coverage.
- **Budgets, sampling and presenters.** Fail the run on a threshold or on a regression relative to previous runs, poll metrics during long steps, and write streamed JSON, aggregated JSON, Chart.js HTML reports, a comparison against previous runs or OTLP metrics for an OpenTelemetry collector.

The full documentation (observers, presenters, output format, multiple workers, fixture mode, sharding, extending, FAQ) is in the [repository README](https://github.com/ntrotner/test-metrics#playwright-performance-reporter).

## Install

```bash
npm install --save-dev playwright-performance-reporter
```

Requirements:

- Node.js `>= 22`
- `@playwright/test` 1.50 or later (1.x)
- Chromium. Other browsers run, but no metrics are collected for them.

The package is ESM-only (`"type": "module"`).

## Usage in `playwright.config.ts`

Register the reporter with its options as the second element of the reporter tuple. Three parts are required:

1. `workers: 1` and `fullyParallel: false`, as all browsers would share one debugging port. Multiple workers are described under [Multiple workers](https://github.com/ntrotner/test-metrics#multiple-workers).
2. A project whose `use` comes from a `devices[...]` preset, which sets the `defaultBrowserType` the reporter detects the browser by.
3. `--remote-debugging-port=<port>` in `launchOptions.args`, the port the reporter connects to.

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

Step metrics are recorded for `test.step()` blocks. Run `npx playwright test` to get `performance.json` and `performance.html` in the working directory.

## Options

The options are typed as `Options`, exported by the package.

| Field             | Type                | Required | Default                                                          | Description                                                                                                                                                                                 |
|-------------------|---------------------|----------|------------------------------------------------------------------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `browsers`        | `BrowserOptions`    | yes      | none                                                             | Observers per browser and hook. See below.                                                                                                                                                  |
| `deleteOnFailure` | `boolean`           | yes      | none                                                             | If the Playwright run status is not `passed`, call `delete()` on every presenter. This removes the generated files.                                                                         |
| `presenters`      | `PresenterWriter[]` | no       | one `jsonChunkPresenter` writing `./performance-report-<epochMs>.json` | Output writers. Every chunk is sent to every presenter.                                                                                                                                     |
| `budgets`         | `BudgetOptions`     | no       | none (purely passive)                                            | Performance budgets checked against the final (`onStop`) metrics, with static `max`/`min` limits or `relative` to the baseline of previous runs. A violation fails the run by default and, with `annotate: 'auto'` (default) on GitHub Actions, is also written as an `::error` annotation (`::warning` with `onViolation: 'warn'`, `::notice` for a skipped rule; `annotate: false` turns them off). A rule that checked nothing, e.g. after a renamed step or a removed observer, and one that checked only part of the executions are logged, annotated and listed in the Markdown summary; `onUnchecked: 'fail'` (default `'warn'`) fails the run if a rule checked nothing, except in a `--shard` run, see [Unchecked rules](https://github.com/ntrotner/test-metrics#unchecked-rules). The message escapes `%`, CR and LF (`%25`, `%0D`, `%0A`), and GitHub shows at most 10 annotations per level per step and 50 per job, hiding the rest, so the log and the Markdown summary stay the full record; see [Annotations on GitHub Actions](https://github.com/ntrotner/test-metrics#annotations-on-github-actions). See [Budgets](https://github.com/ntrotner/test-metrics#budgets).                                                           |
| `maxListeners`    | `number`            | no       | Node default (`10`)                                              | Sets `EventEmitter.setMaxListeners()` globally. Raise it if many presenters cause a `MaxListenersExceededWarning`. `0` removes the limit.                                                  |
| `debuggingPort`   | `{perWorker: boolean; base?: number}` | no | one port from `launchOptions.args` | With `perWorker: true`, each test is measured on port `base + parallelIndex` of its worker. `base` defaults to the port in `launchOptions.args`, or `9222`. See [Multiple workers](https://github.com/ntrotner/test-metrics#multiple-workers). |
| `mode`            | `'port' \| 'fixture'` | no | `'port'` | `fixture`: tests are measured inside their worker by `withPerformance` of `playwright-performance-reporter/worker`, and the reporter only writes the attached measurements. See [Fixture mode](https://github.com/ntrotner/test-metrics#fixture-mode). |
| `steps`           | `{categories?: StepCategory[]; titlePattern?: string; nested?: boolean}` | no | every `test.step()` | Steps measured by `onTestStep` and sampling. See [Measuring without `test.step()`](https://github.com/ntrotner/test-metrics#measuring-without-teststep). |
| `metadata`        | `Record<string, string> \| () => Record<string, string>` | no | detected | Information about the run, written to the `metadata` field of every test entry. Merged over the detected values: `ci`, `commit`, `branch`, `ciRunId`, `ciRunUrl` (GitHub Actions, GitLab CI, else git), `platform`, `cpu`, `memory`, `node`. |
| `scoring`         | `{device?: 'mobile' \| 'desktop'} \| false` | no | `{device: 'desktop'}` | Lighthouse-like `performanceScore` of every page at the stop of a test or step. See [Performance score](https://github.com/ntrotner/test-metrics#performance-score). |
| `snapshots`       | `{enabled?: boolean; maxBytes?: number}` | no | `{enabled: false, maxBytes: 65536}` | Named JSON snapshots that observers record next to their metrics, merged per key over the default. Off by default, as app state may hold secrets. See [Snapshots](https://github.com/ntrotner/test-metrics#snapshots). |

### Relative budgets

A budget rule with `relative` fails a test or step that is more than a fraction above (`max`) or below (`min`) the median of previous runs under the same conditions. The baseline comes from the compact history of `comparisonPresenter`, which has to be one of the `presenters`:

```ts
const comparison = new nativePresenters.comparisonPresenter({
  historyDir: './performance-history', // one compact record per run, kept between runs
  historyStore: gitBranchHistoryStore({branch: 'performance-history'}), // optional: restores historyDir on CI runners that start empty
  outputDir: './',
  baselineWindow: 20,                  // at most 20 previous runs form a baseline
  minBaselineRuns: 3,                  // with fewer runs, relative rules are skipped
  maxHistoryRuns: 200,                 // compact records kept in historyDir
});

const performanceReporterOptions: Options = {
  // ...
  presenters: [comparison],
  budgets: {
    rules: [
      {metric: 'largestContentfulPaint', max: 4000},             // static limit
      {metric: 'largestContentfulPaint', relative: {max: 0.1}},  // at most 10% above the baseline
    ],
  },
};
```

A rule without enough previous runs is skipped and logged, never failed. The history starts empty: files of earlier versions are not read. Details, including the history format, are under [Relative budgets](https://github.com/ntrotner/test-metrics#relative-budgets) and [`comparisonPresenter`](https://github.com/ntrotner/test-metrics#comparisonpresenter).

`historyStore` keeps a remote copy of `historyDir`: it fills the folder before the history is read and receives the record and the pruned records of every run. `gitBranchHistoryStore({branch, remote?, path?})` keeps them on a branch of a git repository (push needs `contents: write` on GitHub Actions), and any other location implements the exported `HistoryStore` type. A failing store only logs a warning. See [History store](https://github.com/ntrotner/test-metrics#history-store).

`defaultOptions` is exported as a ready-made starting point (`allPerformanceMetrics` on `onTest`, `usedJsHeapSize` sampled every 1000 ms). Pass it yourself: `['playwright-performance-reporter', defaultOptions]`.

### `browsers`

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
| `onTestStep` | `onStart` at `test.step()` begin, `onStop` at its end. Only steps of category `test.step`, unless [`steps`](https://github.com/ntrotner/test-metrics#measuring-without-teststep) selects others. | `startMetrics` / `stopMetrics` of the step entry                              |
| `sampling`   | `onSampling` every `samplingTimeoutInMilliseconds`, while a test or step is running   | `samplingMetrics` of the step (or test) that is active at that moment         |

Only `chromium` collects data today. The observers (`nativeChromiumObservers`), presenters (`nativePresenters`) and their options are listed in the [repository README](https://github.com/ntrotner/test-metrics#chromium-observers).

## JSON Schemas

The package ships a JSON Schema (draft 2020-12) for its JSON reports and run records, generated from its types, so tools in any language can validate the files and notice format changes:

| Schema                                                              | File                                              |
|---------------------------------------------------------------------|---------------------------------------------------|
| `playwright-performance-reporter/schemas/chunk.schema.json`         | `jsonChunkPresenter`                              |
| `playwright-performance-reporter/schemas/aggregate.schema.json`     | `jsonAggregatePresenter`                          |
| `playwright-performance-reporter/schemas/timeline-data.schema.json` | `timelineDataPresenter`                           |
| `playwright-performance-reporter/schemas/comparison-report.schema.json` | The JSON report of `comparisonPresenter`      |
| `playwright-performance-reporter/schemas/statistics-report.schema.json` | `statisticsPresenter`                         |
| `playwright-performance-reporter/schemas/run-record.schema.json`    | A run record (version 2) in `historyDir` of `comparisonPresenter` |
| `playwright-performance-reporter/schemas/state-comparison-report.schema.json` | The JSON report of `stateComparisonPresenter` |

With [Ajv](https://ajv.js.org/) (`npm i -D ajv`), on Node 22 and later:

```js
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import Ajv2020 from 'ajv/dist/2020.js';

const require = createRequire(import.meta.url);
const schema = require('playwright-performance-reporter/schemas/comparison-report.schema.json');
const ajv = new Ajv2020({allErrors: true});
ajv.addKeyword('x-format-version'); // the format version of the chunk, aggregate and timeline schemas
const validate = ajv.compile(schema);

const report = JSON.parse(readFileSync('performance-comparison.json', 'utf8'));
if (!validate(report)) {
  console.error(validate.errors);
  process.exit(1);
}
```

The objects are open: ignore keys you do not know, as custom observers and new minor versions add them. A breaking change publishes a new file, e.g. `chunk.v2.schema.json`, and keeps the old one. The formats and the versioning are described under [Output format](https://github.com/ntrotner/test-metrics#output-format).

## Sharding

With `--shard=i/n` in port mode, every shard writes the reports and the history record of its own tests, and the record carries its `shard: {current, total}`. The package installs the `playwright-performance-reporter` bin, which merges the output folders of all shards into one aggregate, comparison, Markdown summary and history record:

```bash
npx playwright-performance-reporter merge shard-1 shard-2 shard-3 --history performance-history --out merged
```

Each folder holds the `performance-history` folder of the shard's `comparisonPresenter` and the `performance-aggregate.json` of its `jsonAggregatePresenter`. The flags are `--allow-partial`, `--out <dir>`, `--history <dir>`, `--history-folder <name>`, `--aggregate-file <name>`, `--summary-file <name>`, `--json` and `--help`. It exits with `0` when merged, `1` when the shards cannot be merged (a missing or duplicate shard, different totals or CI runs, ...) and `2` on wrong usage or an unexpected error. Shards of one run are recognized by `metadata.ciRunId`, which is detected on GitHub Actions and GitLab CI; set it yourself elsewhere. `mergeShards()` and `MergeShardsError` do the same from code and also evaluate budgets on the merged run; the command has no budget option, so relative budgets on the merged run need `mergeShards()`. In fixture mode, use Playwright's blob reporter and `npx playwright merge-reports` instead. Details and a GitHub Actions workflow are under [Sharding](https://github.com/ntrotner/test-metrics#sharding).

The run record is version 2: records of version 1 are not read, so the history starts empty once after the upgrade.

## Agent skill

The package ships an [Agent Skill](https://agentskills.io) for coding agents in `skills/playwright-performance-reporter/`: what the reporter can measure, gate and report, every observer and presenter, how to read the reports and the history, and how to trace a budget violation or regression to its commit and cause. It matches the installed version. Link it into the skills folder of your agent, e.g. for Claude Code:

```bash
mkdir -p .claude/skills
ln -s ../../node_modules/playwright-performance-reporter/skills/playwright-performance-reporter .claude/skills/playwright-performance-reporter
```

## License

[MIT](LICENSE)
