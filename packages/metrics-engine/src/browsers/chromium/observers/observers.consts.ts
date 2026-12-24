import {
  AppStateObserver,
} from './app-state/app-state.observer';
import {
  AllPerformanceMetricsObserver,
} from './all-performance-metrics/all-performance-metrics.observer';
import {
  CoverageObserver,
} from './coverage/coverage.observer';
import {
  CpuProfilerObserver,
} from './cpu-profiler/cpu-profiler.observer';
import {
  EventLogObserver,
} from './event-log/event-log.observer';
import {
  HeapDiffObserver,
} from './heap-diff/heap-diff.observer';
import {
  HeapDumpObserver,
} from './heap-dump/heap-dump.observer';
import {
  HeapGrowthObserver,
} from './heap-growth/heap-growth.observer';
import {
  HeapObjectsTrackingObserver,
} from './heap-objects-tracking/heap-objects-tracking.observer';
import {
  HeapProfilerSamplingObserver,
} from './heap-profiler-sampling/heap-profiler-sampling.observer';
import {
  LongAnimationFramesObserver,
} from './long-animation-frames/long-animation-frames.observer';
import {
  LongTasksObserver,
} from './long-tasks/long-tasks.observer';
import {
  NavigationTimingObserver,
} from './navigation-timing/navigation-timing.observer';
import {
  NetworkActivityObserver,
} from './network-activity/network-activity.observer';
import {
  RequestTimingObserver,
} from './request-timing/request-timing.observer';
import {
  ResourceTimingObserver,
} from './resource-timing/resource-timing.observer';
import {
  StoreActionsObserver,
} from './store-actions/store-actions.observer';
import {
  TraceCaptureObserver,
} from './trace-capture/trace-capture.observer';
import {
  TotalJsHeapSizeObserver,
} from './total-js-heap-size/total-js-heap-size.observer';
import {
  UsedJsHeapSizeObserver,
} from './used-js-heap-size/used-js-heap-size.observer';
import {
  UserTimingObserver,
} from './user-timing/user-timing.observer';
import {
  WebVitalsObserver,
} from './web-vitals/web-vitals.observer';

export const nativeChromiumObservers = {
  allPerformanceMetrics: AllPerformanceMetricsObserver,
  appState: AppStateObserver,
  coverage: CoverageObserver,
  cpuProfiler: CpuProfilerObserver,
  eventLog: EventLogObserver,
  heapDiff: HeapDiffObserver,
  heapDump: HeapDumpObserver,
  heapGrowth: HeapGrowthObserver,
  heapObjectsTracking: HeapObjectsTrackingObserver,
  heapProfilerSampling: HeapProfilerSamplingObserver,
  longAnimationFrames: LongAnimationFramesObserver,
  longTasks: LongTasksObserver,
  navigationTiming: NavigationTimingObserver,
  networkActivity: NetworkActivityObserver,
  requestTiming: RequestTimingObserver,
  resourceTiming: ResourceTimingObserver,
  storeActions: StoreActionsObserver,
  totalJsHeapSize: TotalJsHeapSizeObserver,
  traceCapture: TraceCaptureObserver,
  usedJsHeapSize: UsedJsHeapSizeObserver,
  userTiming: UserTimingObserver,
  webVitals: WebVitalsObserver,
} as const;
