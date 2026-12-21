# Observers

Every observer is a class of `nativeChromiumObservers`, created with `new` and registered in `browsers.chromium.onTest.metrics`, `onTestStep.metrics` or `sampling.metrics` (`{samplingTimeoutInMilliseconds, metric}`). Each one writes its keys into the `metric` of one `TargetMetric` per CDP target (page, iframe, worker, ...).

`ObserverOptions` is `{triggerGarbageCollectionOnObserve: boolean}`: the argument is optional, but the field is required when an object is passed. `true` forces a garbage collection before every measurement, which makes heap values comparable.

## Pick by question

| Question | Observer |
|---|---|
| How much memory, DOM, layout, script time? | `allPerformanceMetrics`, `usedJsHeapSize`, `totalJsHeapSize` |
| Where does CPU time go? | `cpuProfiler` |
| How fast does the page render, and why not faster? | `webVitals({attribution: true})`, `navigationTiming` |
| What blocks the main thread? | `longTasks` (that it was blocked, TBT), `longAnimationFrames` (which scripts) |
| What does the network cost? | `networkActivity` (CDP view, HAR, third parties), `resourceTiming` (browser view, phases, cache) |
| Did a new console error appear, or the order of requests and navigations change? | `eventLog` (signature of the sequence, first divergent event in the comparison) |
| How fast are API calls, also without a page? | `requestTiming` (fixture mode only) |
| When are the app's own milestones reached? | `userTiming` |
| Does memory leak? | `heapGrowth`, then `heapDiff` |
| I need to look at it in DevTools | `traceCapture`, `heapDiff({writeSnapshots: true})`, `networkActivity({har})`, `heapDump` |

## Reference

| Observer | Keys in `metric` | Units | Hooks with data | Options |
|---|---|---|---|---|
| `allPerformanceMetrics` | Every counter of CDP `Performance.getMetrics`: `Nodes`, `Documents`, `Frames`, `JSEventListeners`, `LayoutObjects`, `LayoutCount`, `RecalcStyleCount`, `LayoutDuration`, `RecalcStyleDuration`, `ScriptDuration`, `V8CompileDuration`, `TaskDuration`, `ThreadTime`, `ProcessTime`, `JSHeapUsedSize`, `JSHeapTotalSize`, ... | counts; `*Duration`/`*Time` **seconds**; `JSHeap*` bytes | start, sampling, stop | `ObserverOptions` |
| `usedJsHeapSize` / `totalJsHeapSize` | `usedJsHeapSize` / `totalJsHeapSize` | bytes | start, sampling, stop | `ObserverOptions` |
| `cpuProfiler` | `cpuProfileDuration`, `cpuProfileSampleCount`, `cpuProfileActiveTime`, `cpuProfileScriptTime`, `cpuProfileGarbageCollectorTime`, `cpuProfileProgramTime`, `cpuProfileIdleTime` | ms | stop (start begins profiling) | `{samplingIntervalInMicroseconds?: 1000, triggerGarbageCollectionOnObserve?: true}` |
| `webVitals` | `largestContentfulPaint`, `firstContentfulPaint`, `cumulativeLayoutShift`, `interactionToNextPaint`; with `attribution`: `lcpElement`, `lcpUrl`, `lcpRenderDelay`, `lcpSize`, `clsLargestShiftSource`, `clsLargestShiftValue`, `inpTarget`, `inpEventType`, `inpInputDelay`, `inpProcessingDuration`, `inpPresentationDelay` | ms since time origin, CLS score, selectors as strings | start, sampling, stop | `{attribution?: false}` |
| `longTasks` | `longTaskCount`, `totalLongTasksDuration`, `totalBlockingTime`, `maxLongTaskDuration` | count, ms | start (0), sampling, stop | none |
| `longAnimationFrames` | `loafSupported`, `loafCount`, `totalLoafDuration`, `totalLoafBlockingDuration`, `maxLoafDuration`, `totalForcedStyleAndLayoutDuration`, `loafTopScripts` (JSON string of `[{sourceURL, sourceFunctionName, invoker, invokerType, duration, forcedStyleAndLayoutDuration, count}]`), `loafFrames` (with `includeFrames`) | count, ms | start (0), sampling, stop | `{topScripts?: 5, includeFrames?: false}` |
| `userTiming` | `userTiming:measure:<name>`, `userTiming:mark:<name>`, `userTiming:element:<identifier>`, `userTimingMarkCount`, `userTimingMeasureCount`, `userTimingElementCount`, `userTimingDroppedNames` | ms, counts | start, sampling, stop | `{namePattern?: '*', entryTypes?: ['mark', 'measure', 'element'], prefix?: 'userTiming', maxNames?: 50}` |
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
- `requestTiming` only records the `request` fixture of the `test` returned by `withPerformance`, not `page.request` or `request.newContext()`. Its values appear on a virtual target of type `playwright`.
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

`client` is a connected `chrome-remote-interface` client for one target, so any CDP domain is available. If an observer throws, its measurement of that target is skipped. Plugins of `nativeChromiumPlugins`: `performanceDomainPlugin`, `heapProfilerDomainPlugin`, `profilerDomainPlugin`, `networkDomainPlugin`, `heapGarbageCollectorPlugin`, `createThrottlingPlugin(conditions)`.
- `eventLog` entries are `{kind, text}` without timestamps or ids: `console` `<type>:<args>`, `error` the first line of the exception, `navigation` the main frame URL and `request` `<METHOD> <URL>`, both URLs without query and hash; whitespace collapses, `normalize` runs before the text is cut to 200 characters. The order across kinds is the arrival order, which Chromium does not guarantee, so a flaky signature needs `normalize` (timestamps, ids) or `urlFilter` (third parties), or `kinds` with a single kind. Only the first `maxEvents` entries enter the signature and file, the counters keep counting. In port mode the events at the very start and end of a step can be missed. The file is written only with `outputDir`, since console text can hold secrets.
