# Presenters and their files

Presenters are classes of `nativePresenters`, passed in `Options.presenters`. Every measurement reaches every presenter as a chunk; without `presenters` a single `jsonChunkPresenter` writes `./performance-report-<epochMs>.json`. Check the config for the actual `outputDir` and file names before reading.

| Presenter | Writes | Options |
|---|---|---|
| `jsonChunkPresenter` | `ResultAccumulator[]`, one chunk per measurement, streamed | `{outputDir, outputFile}` |
| `jsonAggregatePresenter` | One `ResultAccumulator` with all chunks merged per test and step, on close | `{outputDir, outputFile, pretty?}` |
| `timelineDataPresenter` | `[{labels, values, name, execution, timestamp}]`, numeric values only | `{outputDir, outputFile}` |
| `statisticsPresenter` | count, min, max, mean, MAD and percentiles of every metric per test and step across executions | `{outputDir, outputFile, percentiles?: [0.5, 0.75, 0.95], includeRetries?: false, pretty?}` |
| `chartPresenter` | Self-contained HTML: summary cards and a timeline per test and metric, links to files of observers (`*File` keys) | `{outputDir, outputFile, inlineAssets?: true}` |
| `comparisonPresenter` | `historyDir/<runFilePrefix>-<ISO time>.json` (compact record of the run), `performance-comparison.json` and `.html` in `outputDir` | `{historyDir, outputDir, runFilePrefix?, maxHistoryRuns?: 200, requiredMetrics?, comparedMetrics?, recentRuns?: 3, baselineWindow?: 20, relativeThreshold?: 0.1, zScoreThreshold?: 2, minBaselineRuns?: 3, bandPercentile?, visualReportOutputFile?, jsonReportOutputFile?, runSortValue?, runLabel?}` |
| `markdownSummaryPresenter` | Markdown table: duration, metrics and verdict per test and step, then *Budget violations* and *Skipped budget rules*; appended to `$GITHUB_STEP_SUMMARY` | `{outputDir, outputFile, metrics?, comparison?: <the comparisonPresenter instance>, githubStepSummary?: true, title?}` |
| `waterfallPresenter` | Self-contained HTML with a waterfall and transfer per domain of every HAR of `networkActivity({har})` | `{outputDir, outputFile, maxRequests?: 200}` |

## Schemas

Every JSON file has a draft 2020-12 JSON Schema in the package, `playwright-performance-reporter/schemas/<file>` (on disk `node_modules/playwright-performance-reporter/schemas/`), generated from the types of the installed version. They are the full reference of the shapes below:

| Schema file | Validates | Version |
|---|---|---|
| `chunk.schema.json` | `jsonChunkPresenter`: `ResultAccumulator[]` | format version 1 (`x-format-version`, no key in the file) |
| `aggregate.schema.json` | `jsonAggregatePresenter`: one `ResultAccumulator` | format version 1 (`x-format-version`, no key in the file) |
| `timeline-data.schema.json` | `timelineDataPresenter`: `TimelineDataPoint[]` | format version 1 (`x-format-version`, no key in the file) |
| `comparison-report.schema.json` | `performance-comparison.json` of `comparisonPresenter` | `schemaVersion: 1` |
| `statistics-report.schema.json` | `statisticsPresenter` | `schemaVersion: 1` |
| `run-record.schema.json` | `historyDir/<runFilePrefix>-<ISO time>.json` | `version: 1` (the one record that says `version`, not `schemaVersion`) |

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

A custom presenter implements `PresenterWriter`: `write(chunk)`, `close()`, `delete()`, and optionally `onBudgetViolations`, `onBudgetSkipped` and `resolveBudgetRules` (how `comparisonPresenter` provides relative baselines).

## Raw measurements: chunks and aggregate

```ts
type ResultAccumulator = Record<string /* Playwright test id */, Record<string /* 'TEST_CASE_PARENT' or step id */, TestPerformance>>;
type TestPerformance = {
  name: string;                     // test: title path joined by ' > ', step: step title path
  startMeasurement: number; endMeasurement: number;           // Unix ms
  startMeasurementOffset?: number; endMeasurementOffset?: number; // ms the measurement took; high = drift
  startMetrics: TargetMetric[]; stopMetrics: TargetMetric[]; samplingMetrics: TargetMetric[];
};
type TargetMetric = {metric: Record<string, string | number>} & {id?, type?, title?, url?}; // one per observer and CDP target
```

The `TEST_CASE_PARENT` entry also carries `conditions`, `metadata` (`commit`, `branch`, `ci`, `ciRunUrl`, `platform`, `cpu`, `memory`, `node`, plus `Options.metadata`) and `execution: {repeatEachIndex, retry}`. JSON-string metrics (`loafTopScripts`, `heapDiffTopClasses`, `slowestRequests`) need a second `JSON.parse`.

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
| `excludedRuns` | `{file, reason, missingMetrics?}`: other conditions, missing metrics, old history format |
| `steps[]` | `{key, kind: 'test' \| 'step', name, status, duration, changes[]}`, `status` one of `regressed`, `improved`, `mixed`, `unchanged`, `noisy`, `new`, `missing` |
| `steps[].changes[]` | `{metric, kind, unit, status, current, baselineMedian, baselineSpread, absoluteChange, relativeChange, zScore, recentRuns, baselineRuns, series: [{runId, value}]}` |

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

Every file `<runFilePrefix>-<ISO time>.json` in `historyDir` is a `RunRecord` (`version: 1`), 40 to 80 kB for a small suite:

```text
{version, id, file, startedAt (Unix ms), conditions, metadata: {commit, branch, ...},
 entities: {"<testId>|<stepName>|<occurrence>": {key, kind, testId, testName, stepName, order, duration,
   metrics: {<metric>: {kind, value, lower, median, upper, observations}},   // what the comparison uses
   finalMetrics: {<metric>: number[]},                                       // onStop values, what budgets check
   attribution: {lcp: {element, url, ...}, cls: {...}, inp: {...}},          // with webVitals({attribution: true})
   longAnimationFrameScripts: [{sourceURL, sourceFunctionName, invoker, duration, count, ...}]}}}
```

Records of other versions and the per-run chunk files of earlier reporter versions are not read. A metric of one step across the history, oldest first, with the commit of each run:

```bash
node -e '
const fs = require("fs"), path = require("path");
const [dir, stepName, metric, conditions = "unthrottled"] = process.argv.slice(1);
const runs = fs.readdirSync(dir).filter(f => f.endsWith(".json"))
  .map(f => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")))
  .filter(r => r.version === 1 && (r.conditions ?? "unthrottled") === conditions)
  .sort((a, b) => a.startedAt - b.startedAt);
for (const run of runs)
  for (const e of Object.values(run.entities).filter(e => e.stepName === stepName))
    console.log(new Date(run.startedAt).toISOString(), run.metadata?.commit?.slice(0, 7), e.finalMetrics?.[metric]?.join(","), e.metrics[metric]?.value);
' performance-history "Open profile" largestContentfulPaint
```

## Statistics report

`statistics-report.schema.json`: `{schemaVersion: 1, generatedAt, percentiles, tests: [{name, executions, test: StepStatistics, steps: StepStatistics[]}]}` with `StepStatistics = {name, occurrence, executions, metrics: {<metric>: {count, min, max, mean, mad, p50, p75, p95}}}`. `entityDuration` (ms) is always included. A large `mad` relative to the median means the metric is too noisy for a tight budget.
