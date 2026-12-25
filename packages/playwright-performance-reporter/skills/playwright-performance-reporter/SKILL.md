---
name: playwright-performance-reporter
description: What playwright-performance-reporter can measure, gate and report in Playwright tests, and how to use it. Use when adding performance metrics to a Playwright suite (Web Vitals, JS heap, CPU, long tasks, long animation frames, network, HAR, traces, memory leaks, API request timing, application state against a committed baseline), setting performance budgets, comparing runs to catch regressions, reading its JSON, Markdown or HTML reports, or finding the cause of a budget violation or regression it reported.
---

# playwright-performance-reporter

A Playwright reporter that measures every `test()` and `test.step()` over the Chrome DevTools Protocol (CDP) while the tests run, then writes the values as JSON, Markdown and HTML, checks budgets and compares runs against their history. The specs need no extra code. Only Chromium is measured; Firefox and WebKit run unmeasured.

This skill ships with the package, so it describes the installed version. Everything is exported from `playwright-performance-reporter`: `nativeChromiumObservers`, `nativePresenters`, `nativeChromiumPlugins`, `defaultOptions` and the types (`Options`, `BudgetRule`, `ResultAccumulator`, `ComparisonReport`, `RunRecord`, ...). The `.d.ts` files in `lib/` are the ground truth for option names.

## What is possible

| Goal | How | Result |
|---|---|---|
| Measure what a step costs | Observers in `browsers.chromium.onTestStep.metrics` | `stopMetrics` per step and CDP target (page, iframe, worker) |
| See values change during a long step | `browsers.chromium.sampling.metrics` with an interval | `samplingMetrics`, timeline in `chartPresenter` |
| Web Vitals and what caused them | `webVitals({attribution: true})` | LCP, FCP, CLS, INP, plus the LCP element and url, the shifted element, the slow interaction and its phases |
| Which script blocked the main thread | `longAnimationFrames()`, `longTasks()` | Top scripts by duration with url, function and invoker; TBT |
| CPU time by category | `cpuProfiler()` | Script, GC, program, idle time of the step |
| Unused JS and CSS | `coverage()` in `onTestStep` | Total, used and unused characters and the unused percent of the scripts and stylesheets per step, budgets like `{metric: 'jsUnusedPercent', max: 60}` |
| Network cost, third parties, HAR | `networkActivity({har: {outputDir}, firstPartyHosts})`, `resourceTiming()`, `navigationTiming()` | Requests, bytes and durations per resource type, TTFB and load phases, one HAR per step, `waterfallPresenter` |
| Order of console, error, navigation and request events | `eventLog({outputDir, urlFilter, normalize})` (Chromium) | Counts of events, console errors, uncaught errors and navigations, a signature of the sequence and one JSON event file per step; `comparisonPresenter` lists a changed order under *Sequence changes* with the first divergent event (needs `outputDir`), informational only |
| A DevTools trace to inspect by hand | `traceCapture({outputDir})` | One trace file per step and target, loadable in the Performance panel |
| Memory leaks | `heapGrowth()`, `heapDiff({writeSnapshots: true})` with `repeatEach` | Heap kept alive after GC, surviving classes, detached DOM nodes, `.heapsnapshot` files |
| Application milestones | `userTiming({namePattern: 'app:*'})` | `performance.mark/measure` and `elementtiming` as metrics, usable in budgets and the comparison |
| Catch application state changes (store, feature flags) | `appState({expression: 'window.__store.getState()'})` in `onTest` and `onTestStep`, `stateComparisonPresenter({baselineFile, outputDir, outputFile})` | `path: old → new` per test and step against a committed JSON baseline, in a JSON and a Markdown report |
| Which store actions a step dispatches | `storeActions({ignoreTypes})` in `onTest` (NgRx, NGXS, Zustand via the Redux DevTools API) | Count per action type, the ordered types and a payload digest; the comparison lists added, removed, reordered or payload-changed actions per step, informational only |
| API tests without a page | `requestTiming({endpoints})` in fixture mode | Request counts, failures, p50/p95/max durations per endpoint |
| A single score per page | `scoring: {device: 'mobile' \| 'desktop'}` (on by default) | Lighthouse-like `performanceScore` 0 to 100 from LCP, CLS, FCP, TBT |
| Mobile-like conditions | `browsers.chromium.conditions: {cpuSlowdown, network, disableCache}` | Throttled measurements, labelled with their conditions |
| Fail CI on a threshold | `budgets.rules: [{metric, max \| min}]` | Run status `failed`, log line, list in the Markdown summary |
| Fail CI on a regression | `budgets.rules: [{metric, relative: {max: 0.1}}]` with `comparisonPresenter` | Fails when a value is more than 10% above the median of previous runs |
| Notice a budget that checks nothing | `budgets.onUnchecked: 'fail'` (default `'warn'`) | A renamed step, misspelled metric or removed observer fails the run instead of switching the rule off, see [references/budgets.md](references/budgets.md#unchecked-rules) |
| Stable numbers | Playwright `repeatEach`, `aggregate: 'median'` or `'p75'` in budgets, `statisticsPresenter` | Budgets on the condensed value, count/min/max/mean/MAD/percentiles per metric |
| Track every metric across runs | `comparisonPresenter({historyDir, outputDir})` | Verdict per test and step (`regressed`, `improved`, `noisy`, ...), HTML chart across runs, compact history |
| Summary for a pull request | `markdownSummaryPresenter({comparison})` | Markdown table with verdicts and budget violations, appended to the GitHub Actions job summary |
| Test reports of GitLab and other CI tools | `junitPresenter({outputDir, outputFile, violationsAs?})` | JUnit XML: a testcase per test and step with its metrics, a budget violation as `<failure type="BudgetViolation">` (shows a passed test as failed; `violationsAs: 'system-out'` avoids it) |
| Metrics in a spreadsheet or BI tool | `csvPresenter({outputDir, outputFile, metrics?})` | CSV `test,step,metric,value,unit`, a row per test or step and metric, raw values in their native unit |
| Metrics in an observability backend | `otlpPresenter({endpoint, headers, file})` | One OTLP gauge per metric with a data point per test and step, sent to an OTLP/HTTP collector or written as JSON |
| The state at one point, e.g. heap after login | `await captureState('after-login')` in a test of `withPerformance` (fixture mode, Chromium) | One entry named after the mark with the `onTestStep` observers' metrics |
| Measure specs without `test.step()` | `steps: {categories: ['pw:api'], titlePattern: 'Navigate to *'}` | Playwright API calls, `expect`, fixtures or hooks become measured steps |
| Parallel workers | `debuggingPort: {perWorker: true}` or `mode: 'fixture'` | See [Modes](#modes) |
| Sharding (`--shard=i/n`) | Port mode: every shard keeps `comparisonPresenter` and `jsonAggregatePresenter`, then `npx playwright-performance-reporter merge <dir...> --history <dir>` (or `mergeShards()`). Fixture mode: `--reporter=blob` + `npx playwright merge-reports` | One aggregate, comparison, summary and history record of the whole suite; see [Sharding](#sharding) |
| Read the JSON files in another tool or language | The JSON Schemas in `playwright-performance-reporter/schemas/` | Validate a report or history record, notice a format change |
| Anything else over CDP | A class implementing `ChromiumMetricObserver` or `PresenterWriter` | Custom metrics and output formats |
| App data next to the metrics (store state, action list) | `snapshots: {enabled: true}`, a custom observer calling `snapshots.recordSnapshot(name, value)` | Named JSON per target in chunks, aggregate and the compact history; see [references/observers.md](references/observers.md#snapshots) |

Details of every observer (keys, units, options, cost): [references/observers.md](references/observers.md). Budgets, conditions and the score: [references/budgets.md](references/budgets.md). Presenters and how to read their files: [references/reports.md](references/reports.md). Finding the cause of a violation or regression: [references/investigating.md](references/investigating.md).

## Modes

Pick one before writing observers; it decides how the browser is reached.

| Mode | Config | Use when |
|---|---|---|
| Port (default) | `workers: 1`, `fullyParallel: false`, a `devices[...]` preset, `--remote-debugging-port=9222` in `use.launchOptions.args` | One worker, simplest setup |
| Port per worker | `debuggingPort: {perWorker: true, base: 9222}` in the options, specs import `test` from `base.extend(perWorkerDebuggingPort({base: 9222}))` of `playwright-performance-reporter/worker` | Several workers on one machine |
| Fixture | `mode: 'fixture'` in the options, specs import `test` from `withPerformance(base, options)` of `playwright-performance-reporter/worker`, options in their own module shared by config and fixture | Any number of workers, sharding through `--reporter=blob` + `merge-reports` (the records carry no shard), API tests, measurements that must be awaited |

Port mode measures asynchronously: Playwright doesn't wait, so the next step may already run while a stop measurement is taken (`endMeasurementOffset` shows the drift), and slow `onStop` observers of the last step can miss the closed page. Fixture mode awaits every measurement and its `onTest` stop metrics contain data. Only the fixture mode gives tests the `captureState(name)` test fixture, which must be awaited; it is measured in Chromium only, resolves without measuring in Firefox and WebKit, and port mode doesn't report it. The name `captureState` is reserved: `withPerformance` replaces a fixture of that name from an earlier `extend`.

## Sharding

Each shard of `--shard=i/n` runs its own reporter and reports only its own tests. In port mode the reporter writes `shard: {current, total}` into the run record (from `FullConfig.shard`), and the shards of one CI run are grouped by `metadata.ciRunId` (detected on GitHub Actions and GitLab CI, set it in `Options.metadata` elsewhere).

```bash
npx playwright-performance-reporter merge shard-1 shard-2 --history performance-history --out merged
```

- Each `<dir>` is one shard's output with its `performance-history/` (`--history-folder`) and `performance-aggregate.json` (`--aggregate-file`). `--out` gets the merged aggregate, `performance-comparison.json`/`.html` and the summary (`--summary-file`); `--history` (outside every shard folder) gets the merged record `performance-run-<ciRunId>-<hash>-shards-<total>.json`. `--json` prints the result or the error as JSON.
- Exit `0` merged, `1` not mergeable (`MergeShardsError` codes `no-input`, `unsharded-record`, `total-mismatch`, `run-mismatch`, `invalid-shard`, `duplicate-shard`, `missing-shard`, `conditions-mismatch`, `history-overlap`), `2` usage or unexpected error. Nothing is written on failure.
- Only `missing-shard` can be overridden, with `--allow-partial`: the run is `partial: true` and never a baseline.
- Relative budgets belong on the merged run: `mergeShards({dirs, historyDir, budgets})` returns `budgets.violations` and `budgets.unchecked` instead of failing, and a shard never fails on `onUnchecked`. The CLI has no budget flag.
- In a history, shard records of one run count as one run once all shards are there; incomplete or duplicate groups and shard records without `ciRunId` are listed in `excludedRuns` and never a baseline.

## Minimal config

```ts
import {defineConfig, devices} from '@playwright/test';
import {nativeChromiumObservers, nativePresenters, type Options} from 'playwright-performance-reporter';

const comparison = new nativePresenters.comparisonPresenter({historyDir: './performance-history', outputDir: './'});

const performance: Options = {
  deleteOnFailure: false,
  presenters: [
    new nativePresenters.jsonAggregatePresenter({outputDir: './', outputFile: 'performance.json'}),
    comparison,
    new nativePresenters.markdownSummaryPresenter({outputDir: './', outputFile: 'performance-summary.md', comparison}),
  ],
  budgets: {rules: [
    {metric: 'largestContentfulPaint', max: 2500},
    {metric: 'largestContentfulPaint', relative: {max: 0.1}},
  ]},
  browsers: {
    chromium: {
      onTestStep: {metrics: [
        new nativeChromiumObservers.allPerformanceMetrics(),
        new nativeChromiumObservers.webVitals({attribution: true}),
        new nativeChromiumObservers.longTasks(),
        new nativeChromiumObservers.networkActivity(),
      ]},
    },
  },
};

export default defineConfig({
  workers: 1,
  fullyParallel: false,
  reporter: [['list'], ['playwright-performance-reporter', performance]],
  projects: [{name: 'chromium', use: {...devices['Desktop Chrome'], launchOptions: {args: ['--remote-debugging-port=9222']}}}],
});
```

`comparisonPresenter` compares only runs that contain all its `requiredMetrics` (defaults need `allPerformanceMetrics`, `networkActivity` and `cpuProfiler`); without `cpuProfiler` set `requiredMetrics` to metrics the config collects, otherwise every run is `invalid-current-run`.

## Rules that keep the numbers right

- Measure in steps. Only `test.step()` blocks are measured by default; `onTest` start and stop entries are often empty in port mode, as the page doesn't exist yet or is closed.
- One observer instance per hook and per sampling entry. Observers keep state (`cpuProfiler` holds a lock, `networkActivity` running counters).
- Range observers (`cpuProfiler`, `coverage`, `traceCapture`, `heapProfilerSampling`, `heapObjectsTracking`, `heapGrowth`, `heapDiff`) belong in `onTest` or `onTestStep`, never in `sampling`, and `cpuProfiler`, `coverage` and `traceCapture` in one hook only.
- Units differ: `allPerformanceMetrics` reports `*Duration`/`*Time` in **seconds**, the other observers in milliseconds, sizes in bytes. Budgets compare in the native unit.
- Budgets check the final (`onStop`) values only, never sampling values. A rule that checked nothing only logs a warning unless `onUnchecked: 'fail'` is set. That fails filtered runs (`--grep`) too.
- Heavy observers (`heapDump`, `heapObjectsTracking`, `heapDiff`, `traceCapture`, `cpuProfiler`, `coverage`) slow the page down. Use them to diagnose, not in every CI run, and never on frequent `pw:api` steps.
- `timelineDataPresenter` and `chartPresenter` open their file at construction, `jsonChunkPresenter` with the first measurement: `outputDir` must exist. `jsonChunkPresenter` logs a file it cannot write once, and the run goes on without that report.
- Snapshots are off by default and land in reports and the history: record no secrets, tokens or personal data.
- `deleteOnFailure: true` deletes every report of a failed run, including a budget failure and the compact history record. Keep it `false` when the reports are needed to investigate.
- Comparison and relative budgets only use runs under the same `conditions` and need `minBaselineRuns` (3) earlier runs: keep `historyDir` between runs on the same runner type; on CI runners that start empty, set `historyStore` (`gitBranchHistoryStore({branch})` or a custom `HistoryStore`, see [references/reports.md](references/reports.md)).

## After a run

| File | Read it for |
|---|---|
| Console / CI log | `Budget violation: ...`, `Budget rule skipped: ...`, `Budget rule unchecked: ...` and `Budget rule partly unchecked: ...` lines; on GitHub Actions also `::error`/`::warning`/`::notice` annotations of the run |
| Markdown summary (`markdownSummaryPresenter`) | Overview: duration, key metrics and verdict per test and step, budget violations, skipped and unchecked rules |
| JUnit XML (`junitPresenter`) | Testcases per test and step with duration and metrics as `<property>`, budget violations as `<failure>` |
| CSV (`csvPresenter`) | A row per test or step and metric with its raw value and unit, no budget violations |
| Comparison JSON (`performance-comparison.json`) | Every changed metric of every step against the baseline, with the series of runs |
| `historyDir/<prefix>-<time>.json` | One compact record per run (`version: 2`): condensed and final values, Web Vitals attribution, top scripts, `metadata.commit`, `shard` of a sharded run; merged shard runs are `performance-run-<ciRunId>-<hash>-shards-<total>.json` |
| JSON aggregate / chunks | Raw values per target, e.g. `networkActivities`, `loafTopScripts`, `resourceTimings`, and `snapshots` |
| Statistics JSON | Spread of every metric across `repeatEach` executions |
| State comparison JSON and `.md` (`stateComparisonPresenter`) | Added, removed and changed `appState` paths per test and step against the baseline, `failed`, `baselineInvalid` |
| HAR, traces, heap snapshots | Files written by observers, linked from `chartPresenter` and `waterfallPresenter` |

Every JSON file has a JSON Schema in the package (`playwright-performance-reporter/schemas/`: `chunk`, `aggregate`, `timeline-data`, `comparison-report`, `statistics-report`, `run-record`, each `<name>.schema.json`); validate a file against it before trusting a script that reads it. How to query and validate them: [references/reports.md](references/reports.md). Step by step from a failing pipeline to the commit and the cause: [references/investigating.md](references/investigating.md).

## Common problems

| Symptom | Cause |
|---|---|
| `Port for Chromium not found` | `--remote-debugging-port=<port>` missing in `use.launchOptions.args` |
| Empty `startMetrics` / `stopMetrics` | No `devices[...]` preset (`defaultBrowserType`), no port, more than one worker in port mode, or observers not under `browsers.chromium` |
| No step entries | No `test.step()` in the specs; select other steps with `steps` |
| No entry for a `captureState` mark | Not the fixture mode or not Chromium, the call isn't awaited, or the name doesn't match `steps.titlePattern` |
| `ENOENT` at start, or `Could not write the JSON chunks` with the first measurement | `outputDir` of a presenter doesn't exist |
| Comparison `invalid-current-run` | A `requiredMetrics` entry isn't collected |
| Comparison `no-baseline` / `low-confidence`, relative rule skipped | Fewer than `minBaselineRuns` earlier runs under the same conditions, or `historyDir` not kept (no `historyStore` on CI) |
| Summary of a sharded run lacks tests, `Shard group ... incomplete` in `excludedRuns` | Shards not merged, or a shard missing; run `playwright-performance-reporter merge` over every shard folder |
| `Failed to pull/push the comparison history` warning | `historyStore` failed; the run went on with the local `historyDir`. A rejected push of `gitBranchHistoryStore` usually lacks `contents: write` |
| No `appState:*` keys, empty state report | `expression` missing, or it throws or returns no object or array |
| Heap values jump | Pass `{triggerGarbageCollectionOnObserve: true}` to the heap observers |
