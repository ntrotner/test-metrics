# Presenters and their files

Presenters are classes of `nativePresenters`, passed in `Options.presenters`. Every measurement reaches every presenter as a chunk; without `presenters` a single `jsonChunkPresenter` writes `./performance-report-<epochMs>.json`. Check the config for the actual `outputDir` and file names before reading.

| Presenter | Writes | Options |
|---|---|---|
| `jsonChunkPresenter` | `ResultAccumulator[]`, one chunk per measurement, streamed | `{outputDir, outputFile}` |
| `jsonAggregatePresenter` | One `ResultAccumulator` with all chunks merged per test and step, on close | `{outputDir, outputFile, pretty?}` |
| `timelineDataPresenter` | `[{labels, values, name, execution, timestamp}]`, numeric values only | `{outputDir, outputFile}` |
| `statisticsPresenter` | count, min, max, mean, MAD and percentiles of every metric per test and step across executions | `{outputDir, outputFile, percentiles?: [0.5, 0.75, 0.95], includeRetries?: false, pretty?}` |
| `chartPresenter` | Self-contained HTML: summary cards and a timeline per test and metric, links to files of observers (`*File` keys) | `{outputDir, outputFile, inlineAssets?: true}` |
| `comparisonPresenter` | `historyDir/<runFilePrefix>-<ISO time>.json` (compact record of the run; `performance-run-<ciRunId>-<hash>-shards-<total>.json` for a merge of shards), `performance-comparison.json` and `.html` in `outputDir` | `{historyDir, outputDir, historyStore?, runFilePrefix?, maxHistoryRuns?: 200, requiredMetrics?, comparedMetrics?, recentRuns?: 3, baselineWindow?: 20, relativeThreshold?: 0.1, zScoreThreshold?: 2, minBaselineRuns?: 3, bandPercentile?, visualReportOutputFile?, jsonReportOutputFile?, runSortValue?, runLabel?}` |
| `markdownSummaryPresenter` | Markdown table: duration, metrics and verdict per test and step, then *Sequence changes*, *Budget violations*, *Skipped budget rules* and *Unchecked budget rules*; appended to `$GITHUB_STEP_SUMMARY` | `{outputDir, outputFile, metrics?, comparison?: <the comparisonPresenter instance>, githubStepSummary?: true, title?}` |
| `junitPresenter` | JUnit XML, written on close: a `<testcase>` per test (`classname` = `name` = title) and per step (`classname` = test name, `name` = step), duration and metrics as `<property>` (raw) and `<system-out>` (formatted), budget violations as `<failure type="BudgetViolation">` or in `<system-out>`; unmatched violations on a `Budget` testcase | `{outputDir, outputFile, metrics?, title?: 'Performance report', violationsAs?: 'failure' \| 'system-out'}` |
| `csvPresenter` | CSV, written on close: header `test,step,metric,value,unit`, then a row per test or step and metric (the duration first as `duration`), the step cell empty for tests | `{outputDir, outputFile, metrics?}` |
| `waterfallPresenter` | Self-contained HTML with a waterfall and transfer per domain of every HAR of `networkActivity({har})` | `{outputDir, outputFile, maxRequests?: 200}` |
| `stateComparisonPresenter` | Compares the `appState:*` keys of every test and step with the committed `baselineFile` and writes `outputFile` (JSON) and a Markdown report with its stem and `.md`; creates a missing baseline | `{baselineFile, outputDir, outputFile, ignorePaths?: [], maskPaths?: {}, secretPattern?: RegExp \| false, update?: false, failOnDiff?: false}` |
| `otlpPresenter` | OTLP/HTTP JSON `ExportMetricsServiceRequest` on close: one gauge per metric (raw key, UCUM unit), one data point per test and step with its latest stop value, POSTed to `<endpoint>/v1/metrics`, written to `file`, or both | `{endpoint?, file?, headers?, timeoutMs?: 10000, metrics?, resourceAttributes?}` |

`otlpPresenter` exports once on `close()` and never fails the run: a failed request or file is logged (without header values or URL credentials) and `close()` returns `false`, with one attempt and no retries. Data point attributes are `test.name`, `test.case.id`, plus `test.step.id` and `test.step.name` on steps and `repeatEachIndex` with `repeatEach`; the resource has `service.name`, the run `metadata` and `resourceAttributes`. With neither `endpoint` nor `file` it logs an error and exports nothing. `delete()` removes the file, but metrics already sent stay in the collector.

## Schemas

The JSON reports and run records have a draft 2020-12 JSON Schema in the package, `playwright-performance-reporter/schemas/<file>` (on disk `node_modules/playwright-performance-reporter/schemas/`), generated from the types of the installed version. They are the full reference of the shapes below:

| Schema file | Validates | Version |
|---|---|---|
| `chunk.schema.json` | `jsonChunkPresenter`: `ResultAccumulator[]` | format version 1 (`x-format-version`, no key in the file) |
| `aggregate.schema.json` | `jsonAggregatePresenter`: one `ResultAccumulator` | format version 1 (`x-format-version`, no key in the file) |
| `timeline-data.schema.json` | `timelineDataPresenter`: `TimelineDataPoint[]` | format version 1 (`x-format-version`, no key in the file) |
| `comparison-report.schema.json` | `performance-comparison.json` of `comparisonPresenter` | `schemaVersion: 1` |
| `statistics-report.schema.json` | `statisticsPresenter` | `schemaVersion: 1` |
| `run-record.schema.json` | `historyDir/<runFilePrefix>-<ISO time>.json` | `version: 2`; records of version 1 fail, the reporter does not read them either |
| `state-comparison-report.schema.json` | `stateComparisonPresenter` | `version: 1` |

Objects are open: unknown keys (custom observer metrics, fields of newer minor versions) are valid and to be ignored. A breaking change adds `<name>.v2.schema.json` next to the old file. With Ajv, `ajv/dist/2020.js` and `ajv.addKeyword('x-format-version')`, as strict mode rejects unknown keywords:

```bash
node --input-type=module -e '
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import Ajv2020 from "ajv/dist/2020.js";
const require = createRequire(process.cwd() + "/");
const ajv = new Ajv2020({allErrors: true});
ajv.addKeyword("x-format-version");
const validate = ajv.compile(require(`playwright-performance-reporter/schemas/${process.argv[1]}`));
console.log(validate(JSON.parse(readFileSync(process.argv[2], "utf8"))) || validate.errors);
' comparison-report.schema.json performance-comparison.json
```

A file that fails its schema comes from another reporter version, or was cut off by a crashed run.

A custom presenter implements `PresenterWriter`: `write(chunk)`, `close()`, `delete()`, and optionally `onBudgetViolations`, `onBudgetSkipped`, `onBudgetUnchecked` (rules that checked nothing or only part of the executions, see [budgets.md](budgets.md#unchecked-rules)) and `resolveBudgetRules` (how `comparisonPresenter` provides relative baselines).

## JUnit report

One `<testsuites><testsuite>` with `tests`, `failures` (testcases with at least one `<failure>`), `errors="0"`, `skipped="0"` and `time` in seconds (tests only, steps not added). Names are unique per `classname`: repeats are `<title> (repeat n)` (n = `repeatEachIndex` + 1) and their steps use that as `classname`, a duplicate step title is `<step> (2)`, other clashes `(2)`, `(3)`, ...; a step without a measured test has the `classname` `(unknown test)`. A violation goes to every testcase whose bare title equals its `name`, else to a `Budget` testcase; its message is the `Budget violation: ...` line of the log. With `violationsAs: 'failure'` (default) a test that Playwright passed shows as failed in the CI; `'system-out'` writes the lines there instead and `failures="0"`. Skipped and unchecked budget rules are not written. The failing testcases of a run:

```bash
grep -B1 '<failure' performance-junit.xml
```

## CSV report

Values are raw numbers in the native unit of the metric (`unit` column: `ms`, `s`, `bytes`, `count`, `score`), written with `String(value)` independent of the locale; a `NaN` or infinite value leaves the cell empty, and a metric a row lacks gets no row. Tests and steps are named as in the JUnit report (`(repeat n)`, `(2)`, `(unknown test)`). Quoting follows RFC 4180: CRLF line ends, a cell quoted only if it holds `,`, `"`, CR or LF, quotes doubled. There is no title and there are no budget violations. The LCP of every step:

```bash
grep ',largestContentfulPaint,' performance.csv
```

## Raw measurements: chunks and aggregate

```ts
type ResultAccumulator = Record<string /* Playwright test id */, Record<string /* 'TEST_CASE_PARENT' or step id */, TestPerformance>>;
type TestPerformance = {
  name: string;                     // test: title path joined by ' > ', step: step title path
  startMeasurement: number; endMeasurement: number;           // Unix ms
  startMeasurementOffset?: number; endMeasurementOffset?: number; // ms the measurement took; high = drift
  startMetrics: TargetMetric[]; stopMetrics: TargetMetric[]; samplingMetrics: TargetMetric[];
};
type TargetMetric = {metric: Record<string, string | number>; snapshots?: Record<string, Snapshot>} & {id?, type?, title?, url?}; // one per observer and CDP target
```

The `TEST_CASE_PARENT` entry also carries `conditions`, `metadata` (`commit`, `branch`, `ci`, `ciRunUrl`, `platform`, `cpu`, `memory`, `node`, plus `Options.metadata`) and `execution: {repeatEachIndex, retry}`. JSON-string metrics (`loafTopScripts`, `heapDiffTopClasses`, `slowestRequests`) need a second `JSON.parse`. `snapshots` (with `Options.snapshots.enabled`) are already JSON, kept on the `TargetMetric` of the observer, target and hook that recorded them.

Stop values of one step, per page, from the aggregate:

```bash
node -e '
const report = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
for (const [testId, entries] of Object.entries(report))
  for (const [id, entry] of Object.entries(entries))
    if (entry.name.includes(process.argv[2]))
      for (const target of entry.stopMetrics.filter(t => t.type === "page"))
        console.log(entry.name, target.url, JSON.stringify(target.metric));
' performance.json "Open profile"
```

## Comparison report

`performance-comparison.json` is a `ComparisonReport`:

| Field | Values |
|---|---|
| `status` | `ok`, `low-confidence` (fewer than `minBaselineRuns`), `no-baseline`, `invalid-current-run` (a `requiredMetrics` entry missing) |
| `message` | One-line result, e.g. `Compared 10 step(s) of the latest 3 run(s) to the median of 20 earlier run(s): 3 regressed, ...` |
| `conditions` | Throttling of the current run, or `unthrottled` |
| `currentRun`, `recentRuns`, `baselineRuns` | `{id, file, startedAt}`; `file` is the compact record in `historyDir` |
| `excludedRuns` | `{file, reason, missingMetrics?}`: other conditions, missing metrics, old history format or record version, incomplete or duplicate shard groups, partial runs |
| `steps[]` | `{key, kind: 'test' \| 'step', name, status, duration, changes[]}`, `status` one of `regressed`, `improved`, `mixed`, `unchanged`, `noisy`, `new`, `missing` |
| `steps[].changes[]` | `{metric, kind, unit, status, current, baselineMedian, baselineSpread, absoluteChange, relativeChange, zScore, recentRuns, baselineRuns, series: [{runId, value}]}` |
| `steps[].signatureChanges[]` | Changed order of `storeActions:sequence` or `eventLogSignature`: `{metric, status: 'new' \| 'missing' \| 'changed', changes, added, addedCount, removed, removedCount}`, `changes` of `added`, `removed`, `reordered`, `payloadChanged`, `sequenceChanged` (event files not comparable); for `eventLogSignature` also `baselineFile?`, `recentFile?` and `firstDivergence?: {index, baseline?, recent?, baselineLength, recentLength}`. `signatures` holds them for every test and step, `unchanged` included. The most frequent sequence of the recent runs against that of the baseline runs, the latest on a tie. Informational: it changes no `status`, message, budget or exit code |

`current` is the median of the latest `recentRuns` runs, so a regression shows up after one run but needs a few to dominate. `kind` is `cumulative` (growth within the step, counters and durations), `gauge` (time-weighted mean, e.g. heap) or `total` (Web Vitals, CPU profile, as is). `regressed` means only increases (or a lower `performanceScore`).

Regressed steps and their changes:

```bash
node -e '
const report = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
console.log(report.status, report.message);
for (const step of report.steps.filter(s => s.status === "regressed" || s.status === "mixed"))
  for (const c of step.changes.filter(c => c.status === "increased" || c.status === "decreased"))
    console.log(step.status, step.name, c.metric, c.baselineMedian, "->", c.current, c.unit, c.relativeChange === undefined ? "" : (c.relativeChange * 100).toFixed(1) + "%");
' performance-comparison.json
```

## Compact history

Every file `<runFilePrefix>-<ISO time>.json` in `historyDir` is a `RunRecord` (`version: 2`), 40 to 80 kB for a small suite:

```text
{version, id, file, startedAt (Unix ms), conditions, metadata: {commit, branch, ...},
 shard: {current, total},                                                     // with --shard, one-based
 partial: true,                                                              // a merge lacking shards, never a baseline
 entities: {"<testId>|<stepName>|<occurrence>": {key, kind, testId, testName, stepName, order, duration,
   metrics: {<metric>: {kind, value, lower, median, upper, observations}},   // what the comparison uses
   finalMetrics: {<metric>: number[]},                                       // onStop values, what budgets check
   attribution: {lcp: {element, url, ...}, cls: {...}, inp: {...}},          // with webVitals({attribution: true})
   longAnimationFrameScripts: [{sourceURL, sourceFunctionName, invoker, duration, count, ...}],
   signatures: {<signature metric>: string},                                 // storeActions:sequence, eventLogSignature, eventLogFile, ...
   snapshots: {<target id or 'default'>: {<name>: <JSON>}}}}}               // latest per name, only if recorded
```

`snapshots` is optional, so records without it are valid; with `repeatEach` the first execution's snapshots are kept, and a merged sharded run keeps those of every shard. Budgets, comparison, Markdown, statistics, timeline, chart and waterfall ignore snapshots.

Records of other versions (version 1 before shards were recorded) and the per-run chunk files of earlier reporter versions are not read. A merged sharded run is one record `performance-run-<ciRunId>-<hash>-shards-<total>.json` without `shard`; shard records with the same `metadata.ciRunId` and `shard.total` count as one run once all shards are present, otherwise they are listed in `excludedRuns` (`Shard group 1/3 incomplete (ciRunId 123, 2 of 3 shards)`, `Duplicate shard 2/3 of ciRunId 42`, `Shard record without ciRunId cannot be grouped`). `partial: true` runs lack shards and are never a baseline.

A metric of one step across the history, oldest first, with the commit of each run (shard records and partial runs skipped, merged runs included):

```bash
node -e '
const fs = require("fs"), path = require("path");
const [dir, stepName, metric, conditions = "unthrottled"] = process.argv.slice(1);
const runs = fs.readdirSync(dir).filter(f => f.endsWith(".json"))
  .map(f => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")))
  .filter(r => r.version === 2 && r.shard === undefined && r.partial !== true && (r.conditions ?? "unthrottled") === conditions)
  .sort((a, b) => a.startedAt - b.startedAt);
for (const run of runs)
  for (const e of Object.values(run.entities).filter(e => e.stepName === stepName))
    console.log(new Date(run.startedAt).toISOString(), run.metadata?.commit?.slice(0, 7), e.finalMetrics?.[metric]?.join(","), e.metrics[metric]?.value);
' performance-history "Open profile" largestContentfulPaint
```

### History store

`historyStore` of `comparisonPresenter` keeps a remote copy of `historyDir` on CI runners that start empty; `historyDir` stays the working copy. `pull(historyDir)` runs once before the history is read (budgets, pruning and the comparison see the pulled records); after the record is written and old ones pruned, `push({directory, written: [record], deleted: [pruned records]})` runs before the comparison. A run discarded by `deleteOnFailure` pushes its record in `deleted`. A failing `pull` or `push` only logs `Failed to pull/push the comparison history`.

- `gitBranchHistoryStore({branch, remote?: 'origin', path?: 'performance-history'})`: records in `path` of a branch, created as an orphan on the first push. Each call works in its own temporary shallow clone, never in the checkout; pull copies every file of `path` and keeps local ones; push commits only changes, rebases and retries up to 3 attempts on a concurrent push (other rejections fail at once), never force-pushes; a `path` that is a symbolic link on the branch is skipped on pull and refused on push. On GitHub Actions it uses the token `actions/checkout` stores (only `http.<url>.extraheader` entries whose `<url>` prefixes the remote, unscoped ones only for a remote name) and needs `contents: write`; read-only jobs (forks) still pull. To read the records of a run, fetch the branch: `git fetch origin performance-history && git show FETCH_HEAD:performance-history/<file>`.
- Custom: implement `HistoryStore {pull(directory), push({directory, written, deleted})}`; names are file names relative to `directory`, and unknown names are ignored. A file-copy store is in `example/history-store.ts`.

## State comparison report

`stateComparisonPresenter` writes a `StateComparisonReport` to `outputFile`:

```text
{version: 1, failed, baselineCreated, baselineUpdated, baselineInvalid?,
 entries: {"<test name> :: <step name>": {added: {<path>: value}, removed: {<path>: value}, changed: {<path>: {before, after}}}}}
```

- Entries are keyed `<test name> :: <step name>`, a test's own entry by its test name alone; the test name begins with the project. The last measurement of an entry wins, so two steps of one test with the same name share one.
- Entries without a difference are left out. An entry only in the run is entirely `added`, one only in the baseline (e.g. a skipped test) entirely `removed`. The Markdown report has one line per path, `path: old → new`, with `(none)` for the missing side.
- `ignorePaths` (globs, `*` also crosses dots, so `session.*` covers a subtree) drop paths from both sides first, then `maskPaths` (glob to placeholder, first match wins) and `secretPattern` replace values, then paths are compared. Masks apply to the baseline as it is written and read, so a rotating token is no difference and never reaches the file.
- A missing baseline is created and the run passes, in CI too. `update: true` or `UPDATE_STATE_BASELINE=1` rewrites it without comparing. Without any `appState:*` key the baseline is never touched, not even with `update`; a warning is logged and the report is empty.
- `failed: true` comes from `failOnDiff` with a difference, or from an invalid baseline (`baselineInvalid` holds the structural reason; the file is not overwritten except by `update`). Neither changes the exit code of Playwright: read `failed` to fail a CI job.
- The baseline is `{"version": 1, "entries": {"<entry key>": {"<path>": "<value>"}}}` with sorted keys. `delete()` removes the reports, never the baseline.

## Statistics report

`statistics-report.schema.json`: `{schemaVersion: 1, generatedAt, percentiles, tests: [{name, executions, test: StepStatistics, steps: StepStatistics[]}]}` with `StepStatistics = {name, occurrence, executions, metrics: {<metric>: {count, min, max, mean, mad, p50, p75, p95}}}`. `entityDuration` (ms) is always included. A large `mad` relative to the median means the metric is too noisy for a tight budget.
