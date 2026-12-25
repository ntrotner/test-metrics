# Investigating a violation or regression

The reporter leaves enough behind to go from a failing pipeline to the commit and the cause without rerunning: the log, the reports of the current run and the compact history of earlier runs. Find the file names in the config first (`outputDir`, `outputFile`, `historyDir`, `runFilePrefix` of the presenters).

## 1. What failed

- A run that fails while every test passed is a budget failure: a violation or, with `onUnchecked: 'fail'`, a rule that checked nothing (`Budget rule unchecked: ...`, see [budgets.md](budgets.md#unchecked-rules)). The log has one `Budget violation: ...` line per violation, with the metric, the actual value, the limit, the unit and the test or step. A relative violation adds the baseline, the allowed difference, the change, the number of baseline runs and the conditions.
- *Budget violations*, *Skipped budget rules* and *Unchecked budget rules* of the Markdown summary list the same, together with the verdict of every step.
- `Budget rule skipped` is never a failure: the history has fewer than `minBaselineRuns` runs under these conditions.
- Without budgets, start from `steps[]` of the comparison report with status `regressed` or `mixed`.

## 2. Is it real

- Comparison `status` must be `ok`. `low-confidence` and `no-baseline` mean too few earlier runs; `invalid-current-run` that the run lacks `requiredMetrics`.
- `zScore` and `baselineSpread` of the change tell a shift from noise. `noisy` steps changed within the noise of the baseline.
- Check `conditions` and `metadata` (`platform`, `cpu`, `memory`, `ci`) against the baseline runs: a different runner type explains a uniform shift across all steps.
- A single slow execution: look at `executions` of an aggregated violation, or the statistics report across `repeatEach`.
- `endMeasurementOffset` far above the usual in port mode means the stop measurement drifted into the next step.

## 3. When it started

Read the compact records in `historyDir` with the same `conditions`, ordered by `startedAt` (see the history query in [reports.md](reports.md)): `entities[key].finalMetrics[metric]` are the values budgets check, `entities[key].metrics[metric].value` the condensed values the comparison uses, `metadata.commit` and `metadata.branch` name the commit of every run. The first run whose values leave the band of the earlier ones narrows the change down to the commits since the run before it (`git log <previous>..<first>`). `series` of a change in the comparison report shows the same per run.

## 4. Why

Match the metric to the evidence the run already has, and to the observer that would add it:

| Metric moved | Evidence in the current run | Add if missing |
|---|---|---|
| `largestContentfulPaint`, `firstContentfulPaint` | `attribution.lcp` (element, url, render delay, size) of the record, `lcpElement`/`lcpUrl`; `timeToFirstByte` and phases of `navigationTiming`; the LCP resource in the HAR or `resourceTimings` | `webVitals({attribution: true})`, `navigationTiming()` |
| `cumulativeLayoutShift` | `attribution.cls` / `clsLargestShiftSource` | `webVitals({attribution: true})` |
| `interactionToNextPaint` | `inpTarget`, `inpEventType`, input delay vs processing vs presentation delay | `webVitals({attribution: true})` |
| `totalBlockingTime`, `TaskDuration`, `ScriptDuration`, `cpuProfile*` | `longAnimationFrameScripts` of the record, `loafTopScripts` (url, function, invoker, duration) | `longAnimationFrames({topScripts: 10})`, `cpuProfiler()`, `traceCapture()` for the full picture |
| `totalNetwork*`, `totalTransferSize` | `networkActivities` of the step, `totalNetwork<Type>*` per resource type, third-party totals, the HAR file and the `waterfallPresenter` page | `networkActivity({har: {outputDir: './har'}})`, `resourceTiming()` |
| `jsUnusedBytes`, `jsUnusedPercent`, `cssUnusedBytes`, `cssUnusedPercent` | `jsTotalBytes` / `cssTotalBytes` (more code shipped) against `jsUsedBytes` / `cssUsedBytes` (less of it ran), `totalNetworkScriptTransferSize` and `totalNetworkStylesheetTransferSize` for the new files | `coverage()`, `networkActivity()`; the DevTools Coverage panel for the file and line |
| `JSHeapUsedSize`, `usedJsHeapSize`, `Nodes`, `JSEventListeners` | Heap over time in `samplingMetrics`, growth between steps | `heapGrowth()`, `heapDiff({topClasses: 20, writeSnapshots: true})` with `repeatEach` |
| `requestDuration:<endpoint>`, `requestFailedCount` | `slowestRequests` of `requestTiming` | `requestTiming({endpoints})` in fixture mode |
| `totalConsoleErrors`, `totalPageErrors`, a changed `eventLogSignature` | `signatureChanges` of the step in the comparison report: `firstDivergence` (index, baseline and recent event) and the event files of both runs (`baselineFile`, `recentFile`) | `eventLog({outputDir: './event-logs'})` |
| `userTiming:measure:<name>` | The marks around the measure | `userTiming()` with the marks of the app |
| `storeActions:count`, `storeActions:count:<type>` | `signatureChanges` of the step in the comparison report (`added loadUser (+1)`, `reordered`, `payload changed`); the dispatching code is in the suspect commits | `storeActions()` in `onTest` |
| `performanceScore` | `performanceScoreMissing` and the component metrics above | `webVitals()`, `longTasks()` |
| A path in `changed`, `added` or `removed` of the state comparison report | `path: old → new` of the test or step in its Markdown report; an entry entirely `removed` is a test or step that didn't run | `appState({expression})` with `stateComparisonPresenter`; mask or ignore volatile paths, or rewrite the baseline with `UPDATE_STATE_BASELINE=1` for an expected change |
| `entityDuration` only | The test itself got slower, e.g. waits; compare the Playwright trace | — |

Compare the evidence with the same step of a baseline run (its compact record keeps attribution and top scripts), then read the diff of the suspect commits for the element, script, request or listener it names. If the evidence isn't in the reports, add the observer from the last column for one diagnostic run, locally or in a branch, and remove the heavy ones (`traceCapture`, `heapDiff`, `cpuProfiler`) again afterwards.

## 5. What to do

- A real regression: fix it, and rerun; the next runs show the change in `series`.
- An expected change, e.g. a new feature that loads more: every run joins the history, failed ones included, so the baseline median follows once about half of the latest `baselineWindow` runs have the new level. Until then the relative rule keeps failing; pass it with `onViolation: 'warn'` meanwhile. With `deleteOnFailure: true` failed runs delete their record and never join the baseline. A static budget needs a new limit.
- Noise: condense with `repeatEach` and `aggregate: 'median'` or a percentile, widen `relative`, or keep the runner type constant. Don't tighten a budget below the spread the statistics report shows.
