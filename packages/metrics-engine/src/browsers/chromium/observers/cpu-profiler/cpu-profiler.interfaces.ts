import {
  type ObserverOptions,
} from '@test-metrics/core';

/**
 * Options for the CpuProfilerObserver
 */
export type CpuProfilerObserverOptions = ObserverOptions & {
  /**
   * Sampling interval of the V8 CPU profiler in microseconds.
   */
  samplingIntervalInMicroseconds: number;
};

/**
 * General CPU usage of a profile, all times in milliseconds
 */
export type CpuProfileSummary = {
  /**
   * Time from the start to the end of the profile
   */
  cpuProfileDuration: number;
  cpuProfileSampleCount: number;

  /**
   * Time the CPU was not idle
   */
  cpuProfileActiveTime: number;

  /**
   * Time spent executing JavaScript
   */
  cpuProfileScriptTime: number;

  /**
   * Time spent in garbage collection
   */
  cpuProfileGarbageCollectorTime: number;

  /**
   * Time spent in native browser code
   */
  cpuProfileProgramTime: number;

  /**
   * Time the CPU was idle
   */
  cpuProfileIdleTime: number;
};
