import type {
  PlaywrightTestArgs,
  PlaywrightTestOptions,
  PlaywrightWorkerArgs,
  PlaywrightWorkerOptions,
  TestType,
} from '@playwright/test';

/**
 * Default test type of Playwright
 */
export type BaseTestType = TestType<PlaywrightTestArgs & PlaywrightTestOptions, PlaywrightWorkerArgs & PlaywrightWorkerOptions>;

/**
 * Extension without own test or worker values.
 * Not a `Record`, whose index signature would accept unknown fixtures in the tests.
 */
// eslint-disable-next-line @typescript-eslint/no-restricted-types -- adds no keys, unlike `Record<string, unknown>`
export type NoExtension = object;

/**
 * Options for the per worker debugging port
 */
export type PerWorkerDebuggingPortOptions = {
  /**
   * Port of the worker with parallel index 0. Worker `n` uses `base + n`. Defaults to 9222.
   */
  base?: number;
};
