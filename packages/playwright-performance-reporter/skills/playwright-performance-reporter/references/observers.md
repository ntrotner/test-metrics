# Observers

Every observer is a class of `nativeChromiumObservers`, created with `new` and registered in `browsers.chromium.onTest.metrics`, `onTestStep.metrics` or `sampling.metrics` (`{samplingTimeoutInMilliseconds, metric}`). Each one writes its keys into the `metric` of one `TargetMetric` per CDP target (page, iframe, worker, ...).

`ObserverOptions` is `{triggerGarbageCollectionOnObserve: boolean}`: the argument is optional, but the field is required when an object is passed. `true` forces a garbage collection before every measurement, which makes heap values comparable.

## Pick by question

| Question | Observer |
|---|---|
| How much memory, DOM, layout, script time? | `allPerformanceMetrics`, `usedJsHeapSize`, `totalJsHeapSize` |
| Where does CPU time go? | `cpuProfiler` |
| How much shipped JS and CSS does a step never run? | `coverage` |
| How fast does the page render, and why not faster? | `webVitals({attribution: true})`, `navigationTiming` |
| What blocks the main thread? | `longTasks` (that it was blocked, TBT), `longAnimationFrames` (which scripts) |
| What does the network cost? | `networkActivity` (CDP view, HAR, third parties), `resourceTiming` (browser view, phases, cache) |
| Did a new console error appear, or the order of requests and navigations change? | `eventLog` (signature of the sequence, first divergent event in the comparison) |
| How fast are API calls, also without a page? | `requestTiming` (fixture mode only) |
| When are the app's own milestones reached? | `userTiming` |
| What state (store, feature flags) does a step leave behind? | `appState`, compared by `stateComparisonPresenter` |
| Which store actions does a step dispatch, and did that change? | `storeActions` |
| Does memory leak? | `heapGrowth`, then `heapDiff` |
| I need to look at it in DevTools | `traceCapture`, `heapDiff({writeSnapshots: true})`, `networkActivity({har})`, `heapDump` |

## Reference

| Observer | Keys in `metric` | Units | Hooks with data | Options |
|---|---|---|---|---|
| `allPerformanceMetrics` | Every counter of CDP `Performance.getMetrics`: `Nodes`, `Documents`, `Frames`, `JSEventListeners`, `LayoutObjects`, `LayoutCount`, `RecalcStyleCount`, `LayoutDuration`, `RecalcStyleDuration`, `ScriptDuration`, `V8CompileDuration`, `TaskDuration`, `ThreadTime`, `ProcessTime`, `JSHeapUsedSize`, `JSHeapTotalSize`, ... | counts; `*Duration`/`*Time` **seconds**; `JSHeap*` bytes | start, sampling, stop | `ObserverOptions` |
| `usedJsHeapSize` / `totalJsHeapSize` | `usedJsHeapSize` / `totalJsHeapSize` | bytes | start, sampling, stop | `ObserverOptions` |
| `cpuProfiler` | `cpuProfileDuration`, `cpuProfileSampleCount`, `cpuProfileActiveTime`, `cpuProfileScriptTime`, `cpuProfileGarbageCollectorTime`, `cpuProfileProgramTime`, `cpuProfileIdleTime` | ms | stop (start begins profiling) | `{samplingIntervalInMicroseconds?: 1000, triggerGarbageCollectionOnObserve?: true}` |
| `coverage` | `jsTotalBytes`, `jsUsedBytes`, `jsUnusedBytes`, `jsUnusedPercent`, `cssTotalBytes`, `cssUsedBytes`, `cssUnusedBytes`, `cssUnusedPercent`; a side turned off writes no keys | UTF-16 characters (not bytes), percent 0 to 100 with two decimals, `0` when the total is `0` | stop (start begins coverage) | `{js?: true, css?: true, detailed?: false, triggerGarbageCollectionOnObserve?: false}` |
| `webVitals` | `largestContentfulPaint`, `firstContentfulPaint`, `cumulativeLayoutShift`, `interactionToNextPaint`; with `attribution`: `lcpElement`, `lcpUrl`, `lcpRenderDelay`, `lcpSize`, `clsLargestShiftSource`, `clsLargestShiftValue`, `inpTarget`, `inpEventType`, `inpInputDelay`, `inpProcessingDuration`, `inpPresentationDelay` | ms since time origin, CLS score, selectors as strings | start, sampling, stop | `{attribution?: false}` |
| `longTasks` | `longTaskCount`, `totalLongTasksDuration`, `totalBlockingTime`, `maxLongTaskDuration` | count, ms | start (0), sampling, stop | none |
| `longAnimationFrames` | `loafSupported`, `loafCount`, `totalLoafDuration`, `totalLoafBlockingDuration`, `maxLoafDuration`, `totalForcedStyleAndLayoutDuration`, `loafTopScripts` (JSON string of `[{sourceURL, sourceFunctionName, invoker, invokerType, duration, forcedStyleAndLayoutDuration, count}]`), `loafFrames` (with `includeFrames`) | count, ms | start (0), sampling, stop | `{topScripts?: 5, includeFrames?: false}` |
| `userTiming` | `userTiming:measure:<name>`, `userTiming:mark:<name>`, `userTiming:element:<identifier>`, `userTimingMarkCount`, `userTimingMeasureCount`, `userTimingElementCount`, `userTimingDroppedNames` | ms, counts | start, sampling, stop | `{namePattern?: '*', entryTypes?: ['mark', 'measure', 'element'], prefix?: 'userTiming', maxNames?: 50}` |
| `appState` | `appState:<path>` of every leaf of the `expression` result, e.g. `appState:features.newCheckout`, `appState:items.0.id` | strings | stop | `{expression?, prefix?: 'appState', maxPaths?: 200, maxDepth?: 8}` |
| `storeActions` | `storeActions:count`, `storeActions:count:<type>`, `storeActions:sequence` (types in order, joined by `,`), `storeActions:payloadDigest` (md5), `storeActions:dropped` | counts, strings | start (0), sampling, stop | `{ignoreTypes?: [], payload?: 'hash' \| 'none', maxActions?: 200, maxTypes?: 50}` |
| `navigationTiming` | `timeToFirstByte`, `redirectTime`, `dnsLookupTime`, `tcpConnectTime`, `tlsTime`, `requestTime`, `responseTime`, `domContentLoadedTime`, `domCompleteTime`, `loadEventTime`, `nextHopProtocol`, `navigationTransferSize`, `navigationEncodedBodySize`, `navigationDecodedBodySize` | ms, bytes | start, sampling, stop | `{includeSizes?: true, includeLoadMilestones?: true}` |
| `networkActivity` | `totalNetworkRequests`, `totalNetworkTransferSize`, `totalNetworkDuration`, `networkActivities` (`[{requestId, url, method, status, transferSize, duration, timestamp}]`), `totalNetworkThirdPartyRequests`, `totalNetworkThirdPartyTransferSize`, `totalNetwork<Type>Requests` / `TransferSize` per resource type, `harFile` (stop, with `har`) | count, bytes, ms | start, sampling, stop | `{includeDetailsInSampling?: false, har?: {outputDir, filePrefix?: 'network', urlFilter?}, firstPartyHosts?: string[]}` |
| `eventLog` | `totalEventLogEvents`, `totalConsoleErrors` (console type `error`), `totalPageErrors`, `totalNavigations` (main frame), `eventLogSignature` (md5 of the `{kind, text}` sequence, also for an empty window), `eventLogFile` (with `outputDir` and at least one event) | count, md5 hex, path | start, sampling, stop (signature and file: stop) | `{kinds?: ('console' \| 'error' \| 'navigation' \| 'request')[] /* all */, urlFilter?: glob \| RegExp /* requests and navigations only */, normalize?: {pattern: string \| RegExp; replacement: string}[], maxEvents?: 1000, outputDir?, filePrefix?: 'eventLog'}` |
| `requestTiming` | `requestCount`, `requestFailedCount`, `requestDurationP50`, `requestDurationP95`, `requestDurationMax`, `requestTtfbP95`, `apiRequestCount`, `apiRequestDurationP95`, `requestDuration:<endpoint>` (p95), `slowestRequests` (JSON string) | ms, counts | start (0), sampling, stop | `{endpoints?: [{name, pattern}], topSlowest?: 5}` |
| `resourceTiming` | `totalResources`, `totalTransferSize`, `totalEncodedBodySize`, `totalDecodedBodySize`, `totalDnsTime`, `totalTcpTime`, `totalTlsTime`, `totalRequestTime`, `totalResponseTime`, `totalRedirectTime`, `totalBlockedTime`, `cacheHits`, `timingHiddenResources`, `resourceTimings` (array per resource) | ms, bytes, counts | start, sampling, stop | `{includeDetails?: true, bufferSize?: 500}` |
| `traceCapture` | `traceFile`, `traceSizeBytes`, `traceDataLoss` | path, bytes, 0/1 | stop (start begins tracing) | `{outputDir?: './traces', filePrefix?, categories?, screenshots?: false, compress?: true, startTimeoutInMilliseconds?: 5000}` |
| `heapGrowth` | `heapGrowthBytes`, `nodeGrowth`, `listenerGrowth`, `documentGrowth`, `heapGrowthPerSecond` | bytes, counts | stop (start records the baseline) | none |
| `heapDiff` | `heapDiffAddedObjects`, `heapDiffAddedBytes`, `heapDiffDetachedNodes`, `heapDiffTopClasses` (JSON string of `[{name, count, selfSize}]`), `heapDiffFile` | counts, bytes | stop (start takes a snapshot) | `{topClasses?: 20, writeSnapshots?: false, outputDir?: './heap'}` |
| `heapProfilerSampling` | `heapProfilerSampling` (JSON of the sampling heap profile) | string | stop | `ObserverOptions` |
| `heapDump` | `heap` (full `.heapsnapshot`, very large) | string | start, sampling, stop | `ObserverOptions` |
| `heapObjectsTracking` | `heapObjectsTracking` (snapshot chunks, very large) | string | stop | `ObserverOptions` |

## Behaviour worth knowing

- `longTasks`, `longAnimationFrames` and `userTiming` reset their buffer at every `onStart`, so each step only reports its own entries and sampling shows the growing values within the step. Registering them in both `onTest` and `onTestStep` makes the steps reset the test's buffer.
- `totalBlockingTime` sums `max(0, duration - 50)` of all long tasks, not only between FCP and TTI, so it differs from Lighthouse's TBT. `longAnimationFrames` needs Chromium 123 or later, otherwise `loafSupported` is `0`.
- `networkActivity` counts from the first time its instance saw a target. In port mode the navigation right at the start of a step can be missed. A request is third party if its site differs from the document's site; `firstPartyHosts` decides by host instead (CDNs of the same company count as third party otherwise).
- `navigationTiming` describes the latest navigation, so a step without one reports the previous document. `resourceTiming` reads the current document, so a navigation resets it. Cross-origin entries without `Timing-Allow-Origin` report phases of `0` (`timingHidden: true`).
- `webVitals`: LCP and FCP are left out until the browser recorded them. A navigation step ends at `load`, before the final LCP; sampling or a later step catches it. Attribution selectors are tag, id and up to two classes, e.g. `img#hero.banner`, and empty for removed or cross-origin elements.
- `userTiming` names are sanitized to letters, digits, `_`, `.`, `:` and `-`; the latest entry of a name wins. Filter with `namePattern`, as libraries emit their own marks.
- `appState` captures nothing without `expression`, which is only your option and never built from page data. It evaluates it once per stop of `onTestStep` and `onTest` (`onStart` and `onSampling` do nothing). The result has to be an object or an array: a throw, a non-serializable value or any other result writes no keys. Paths join segments with `.` and arrays by index; values are strings (numbers and bigints via `String`, booleans `'true'`/`'false'`, `null` `'null'`, empty containers `'{}'`/`'[]'`), `undefined`, functions and symbols are skipped. Leaves beyond `maxPaths` and containers deeper than `maxDepth` are dropped in insertion order, so the same state keeps the same paths.
- `appState` values are captured raw. The default secret mask (`[masked]` for path segments like `token`, `password`, `secret`, `authorization`, `cookie`, `apiKey`; it matches path segments only, so a secret under a neutral key such as `headers: [{name: 'token', value: 'abc'}]` or `header: 'Bearer abc'` stays in clear text and needs `maskPaths`), `ignorePaths` and `maskPaths` apply only in `stateComparisonPresenter`; other presenters such as `jsonChunkPresenter` write the raw values, and the baseline is committed, so capture only what you need, e.g. `window.__store.getState().features`. Numeric consumers (`statisticsPresenter`, `comparisonPresenter`, `markdownSummaryPresenter`, the compact record) skip these string keys.
- `storeActions` stands in for `window.__REDUX_DEVTOOLS_EXTENSION__` and records each `send(action, state)` as the type plus, for `payload: 'hash'`, one md5 digest over the types and payloads in order (`payload: 'none'` omits it). The state and raw payloads never reach a report, but the unsalted md5 digest hides a payload only as far as it is hard to guess: a low-entropy payload (a small number, a user ID, an email address) can be found by hashing candidates, so use `payload: 'none'` for personal or secret payloads. Zustand's `devtools`, NgRx `StoreDevtoolsModule` and the NGXS devtools plugin call `connect()` according to their sources, but none is tested against a real app. Redux Toolkit and Redux's DevTools enhancer go through `__REDUX_DEVTOOLS_EXTENSION_COMPOSE__`, which the shim only passes through: their actions are not recorded, and this path is untested.
- `storeActions` is Chromium only (port and fixture mode). Its script runs before the app in documents loaded after the first measurement of a target; a store that connected earlier is missed, so register it in `onTest`. An existing extension (headed profile with Redux DevTools) is kept and nothing is recorded, with a warning. Every `onStart` resets the actions, the buffer is per document and keeps 1000 actions between measurements; the rest, and actions beyond `maxActions` or of types beyond `maxTypes`, count in `storeActions:dropped`.
- The comparison never compares the strings as numbers: it lists `added`, `removed`, `reordered`, `payload changed`, `new` or `missing` per step in `signatureChanges` and under *Sequence changes* of the HTML report and Markdown summary. These verdicts never change a step's status or fail a run, and no budget applies to the strings.
- `requestTiming` only records the `request` fixture of the `test` returned by `withPerformance`, not `page.request` or `request.newContext()`. Its values appear on a virtual target of type `playwright`.
- `captureState(name)` of the fixture mode measures a mark: the `onTestStep` observers take start and stop back to back, so the entry named after the mark (nested as `Step > name` inside a `test.step()`) holds the state at that point in `stopMetrics`. Counters and sizes such as `JSHeapUsedSize` or `usedJsHeapSize` are what it is for; range observers (`cpuProfiler`, `longTasks`, `heapGrowth`, `traceCapture`) cover close to nothing, and sampling usually takes no value. Every call is its own entry, also for a repeated name; `steps.categories` doesn't drop marks, `steps.titlePattern` does.
- `coverage` (opt-in): `new nativeChromiumObservers.coverage()` in `onTestStep`, budget `{metric: 'jsUnusedPercent', max: 60}`. No per-file breakdown, use the DevTools Coverage panel for that. Limits:
  - Only scripts and stylesheets alive at stop count; a navigation within the step drops the earlier document, no deltas per navigation.
  - JS total: source length of every covered script (`Debugger.getScriptSource` at stop), inline and URL-less scripts (Playwright's init scripts) included; `extension:`, `chrome-extension:` and `about:` scripts and unreadable sources are skipped.
  - CSS total: Chromium reports only matched rules (their ranges alone would never show unused CSS), so it is the text length of the page's `regular` stylesheets (`CSS.getStyleSheetText`) added since the observer's first start on the page, minus removed ones; a stylesheet without a matched rule is wholly unused, and `cssUnusedPercent` is the share of stylesheet text, comments and whitespace included, outside the matched rules. A stylesheet loaded before that first start has no text and counts on neither side (not in `cssTotalBytes`, not in `cssUsedBytes`), nor does one whose text cannot be read, so start the step before the page loads its CSS; in port mode the step starts a moment late, so wait briefly before loading.
  - Units are UTF-16 characters, not bytes on the wire.
  - Precise coverage disables some V8 optimizations and CSS tracking slows style recalculation; `detailed: true` (block coverage) costs more. Diagnose with it, not every CI run.
  - One instance per hook, in `onTest` or `onTestStep`, never `sampling` (taking coverage resets it, `onSampling` does nothing); a second start while one runs throws `Start already running`.
  - Runs together with `cpuProfiler`: it never sends `Profiler.disable`, the only call where V8 couples the two, and in the example both write values in the same step. If either reports nothing, use separate steps.
  - Chromium only, tested in port mode; the fixture mode is unverified.
- `traceCapture` writes the trace to a file and only its path to the output. Load it in Chrome DevTools, Performance panel, "Load profile". Tracing slows the page down.
- `heapGrowth` and `heapDiff` force a garbage collection; `heapDiff` snapshots stall the page for up to seconds. To find a leak: repeat the suspicious step with `repeatEach`, budget `{metric: 'heapGrowthBytes', max: 1024 * 1024, aggregate: 'median'}`, and when it grows add `heapDiff` to see the surviving classes, e.g. `Detached <div>`, and `writeSnapshots: true` to inspect retainers in the Memory panel. Compare growth across repeats, as caches and lazy code grow once.

## Custom observer

```ts
import {nativeChromiumPlugins, type CDP, type ChromiumMeasurePlugin, type ChromiumMetricObserver, type Metric} from 'playwright-performance-reporter';

export class DomElementCount implements ChromiumMetricObserver {
  public readonly name = 'domElementCount';
  // Run before each measurement on each target, e.g. to enable a CDP domain
  public readonly plugins: ChromiumMeasurePlugin[] = [nativeChromiumPlugins.performanceDomainPlugin];

  async onStart(accumulator: Metric, client: CDP.Client) { await this.measure(accumulator, client); }
  async onSampling(accumulator: Metric, client: CDP.Client) { await this.measure(accumulator, client); }
  async onStop(accumulator: Metric, client: CDP.Client) { await this.measure(accumulator, client); }

  private async measure(accumulator: Metric, client: CDP.Client) {
    const {result} = await client.Runtime.evaluate({expression: 'document.getElementsByTagName("*").length', returnByValue: true});
    accumulator.domElementCount = Number(result.value);
  }
}
```

`client` is a connected `chrome-remote-interface` client for one target, so any CDP domain is available. The third argument of every hook is a `SnapshotRecorder`, see below. If an observer throws, its measurement of that target is skipped. Plugins of `nativeChromiumPlugins`: `performanceDomainPlugin`, `heapProfilerDomainPlugin`, `profilerDomainPlugin`, `cssDomainPlugin` (`DOM.enable`, then `CSS.enable`), `networkDomainPlugin`, `heapGarbageCollectorPlugin`, `storeActionsScriptPlugin`, `createThrottlingPlugin(conditions)`.
- `eventLog` entries are `{kind, text}` without timestamps or ids: `console` `<type>:<args>`, `error` the first line of the exception, `navigation` the main frame URL and `request` `<METHOD> <URL>`, both URLs without query and hash; whitespace collapses, `normalize` runs before the text is cut to 200 characters. The order across kinds is the arrival order, which Chromium does not guarantee, so a flaky signature needs `normalize` (timestamps, ids) or `urlFilter` (third parties), or `kinds` with a single kind. Only the first `maxEvents` entries enter the signature and file, the counters keep counting. In port mode the events at the very start and end of a step can be missed. The file is written only with `outputDir`, since console text can hold secrets.

## Snapshots

Structured app data (a store state, an action list, a DOM summary) goes into a named JSON snapshot instead of flattened string metrics. Enable it with `snapshots: {enabled: true}` (default `{enabled: false, maxBytes: 65536}`, merged per key) and record in any hook:

```ts
async onStop(accumulator: Metric, client: CDP.Client, snapshots: SnapshotRecorder) {
  const {result} = await client.Runtime.evaluate({expression: 'window.store.getState()', returnByValue: true});
  snapshots.recordSnapshot('storeState', result.value);
}
```

- Accepted: strings, finite numbers, booleans, `null`, arrays and plain objects up to 64 levels deep. Dropped with one warning naming the snapshot and target, never thrown: functions, symbols, `bigint`, `undefined`, `NaN`, `Infinity`, cycles, `Map`, `Set`, `Date`, class instances, the keys `__proto__`/`constructor`/`prototype`, an empty name, and more than `maxBytes` UTF-8 bytes of JSON.
- The value is copied; the last write of a name in a hook wins. Two observers using one name are not told apart, the run record keeps the latest.
- The recorder is always passed and does nothing while disabled; two-parameter observers keep working. Only Chromium records snapshots (port and fixture mode).
- App state may hold secrets: snapshots end up in the JSON reports and the history, so record only what may be stored there.
