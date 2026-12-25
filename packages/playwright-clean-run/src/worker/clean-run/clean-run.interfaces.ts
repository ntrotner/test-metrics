import type {
  PlaywrightTestArgs,
  PlaywrightTestOptions,
  PlaywrightWorkerArgs,
  PlaywrightWorkerOptions,
  TestType,
} from '@playwright/test';

/**
 * Options of the check, none so far
 */
export type CleanRunOptions = Record<string, never>;

/**
 * Option of the test, for `use` in the config and `test.use()`
 */
export type CleanRunTestOptions = {
  /**
   * `false` turns the check off, e.g. for a test that loads no page or a browser other than Chromium
   */
  cleanRun: false | CleanRunOptions;
};

/**
 * The test with its option, but without the fixture that checks, which no test has a use for
 */
export type CleanRunTest = TestType<PlaywrightTestArgs & PlaywrightTestOptions & CleanRunTestOptions, PlaywrightWorkerArgs & PlaywrightWorkerOptions>;
