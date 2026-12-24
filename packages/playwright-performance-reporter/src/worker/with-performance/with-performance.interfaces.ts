import type {
  PlaywrightTestArgs,
  PlaywrightTestOptions,
  PlaywrightWorkerArgs,
  PlaywrightWorkerOptions,
  TestType,
} from '@playwright/test';

/**
 * Fixtures of every test of Playwright, which `withPerformance` builds on
 */
export type BaseTestArgs = PlaywrightTestArgs & PlaywrightTestOptions;

/**
 * Worker fixtures of every test of Playwright
 */
export type BaseWorkerArgs = PlaywrightWorkerArgs & PlaywrightWorkerOptions;

/**
 * Default test type of Playwright
 */
export type BaseTestType = TestType<BaseTestArgs, BaseWorkerArgs>;

/**
 * Measures the state at this point as a zero-length step named `name`, with the `onTestStep` observers.
 * Await it, or the measurement overlaps the next action of the test.
 * Does nothing without a measurement in the worker, e.g. in Firefox, WebKit or the port mode.
 */
export type CaptureState = (name: string) => Promise<void>;

/**
 * Fixtures `withPerformance` adds to every test
 */
export type PerformanceTestArgs = {
  captureState: CaptureState;
};
