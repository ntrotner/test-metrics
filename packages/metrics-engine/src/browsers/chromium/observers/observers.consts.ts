import {
  AllPerformanceMetricsObserver,
} from './all-performance-metrics.observer';
import {
  CpuProfilerObserver,
} from './cpu-profiler.observer';
import {
  HeapDiffObserver,
} from './heap-diff.observer';
import {
  HeapDumpObserver,
} from './heap-dump.observer';
import {
  HeapGrowthObserver,
} from './heap-growth.observer';
import {
  HeapObjectsTrackingObserver,
} from './heap-objects-tracking.observer';
import {
  HeapProfilerSamplingObserver,
} from './heap-profiler-sampling.observer';
import {
  LongAnimationFramesObserver,
} from './long-animation-frames.observer';
import {
  LongTasksObserver,
} from './long-tasks.observer';
import {
  NavigationTimingObserver,
} from './navigation-timing.observer';
import {
  NetworkActivityObserver,
} from './network-activity.observer';
import {
  RequestTimingObserver,
} from './request-timing.observer';
import {
  ResourceTimingObserver,
} from './resource-timing.observer';
import {
  TraceCaptureObserver,
} from './trace-capture.observer';
import {
  TotalJsHeapSizeObserver,
} from './total-js-heap-size.observer';
import {
  UsedJsHeapSizeObserver,
} from './used-js-heap-size.observer';
import {
  UserTimingObserver,
} from './user-timing.observer';
import {
  WebVitalsObserver,
} from './web-vitals.observer';

export const nativeChromiumObservers = {
  allPerformanceMetrics: AllPerformanceMetricsObserver,
  cpuProfiler: CpuProfilerObserver,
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
  totalJsHeapSize: TotalJsHeapSizeObserver,
  traceCapture: TraceCaptureObserver,
  usedJsHeapSize: UsedJsHeapSizeObserver,
  userTiming: UserTimingObserver,
  webVitals: WebVitalsObserver,
} as const;
