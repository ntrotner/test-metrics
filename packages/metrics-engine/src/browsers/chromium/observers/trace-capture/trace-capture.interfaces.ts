import {
  type ObserverOptions,
} from '@test-metrics/core';

/**
 * Options for the TraceCaptureObserver
 */
export type TraceCaptureObserverOptions = ObserverOptions & {
  /**
   * Folder for the trace files. Created if missing.
   */
  outputDir: string;

  /**
   * Prefix of the trace file names. Defaults to `trace`.
   */
  filePrefix: string;

  /**
   * Chrome trace categories. Defaults to the categories of the DevTools Performance panel.
   */
  categories: string[];

  /**
   * Include screenshot events, e.g. for a filmstrip. Defaults to false.
   */
  screenshots: boolean;

  /**
   * Gzip the trace file. Defaults to true.
   */
  compress: boolean;

  /**
   * Milliseconds a start waits for the stop of the previous trace on the same target. Defaults to 5000.
   * Playwright doesn't await the reporter, so the next step can start while the previous one still stops.
   */
  startTimeoutInMilliseconds: number;
};

/**
 * Trace of a target that has not ended yet
 */
export type RunningTrace = {
  /**
   * Resolves once Chrome stopped tracing, so a new trace can be started on the target
   */
  ended: Promise<void>;
  markEnded: () => void;

  /**
   * Resolves if the target disconnects before the trace ended, as Chrome then never completes it
   */
  disconnected: Promise<void>;
  markDisconnected: () => void;
};

/**
 * Summary of a written trace
 */
export type TraceCaptureResult = {
  /**
   * Path of the trace file
   */
  traceFile: string;
  traceSizeBytes: number;

  /**
   * 1 if Chrome reported that the trace buffer overflowed and events were dropped
   */
  traceDataLoss: number;
};
