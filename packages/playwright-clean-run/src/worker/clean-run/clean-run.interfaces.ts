import type {
  PlaywrightTestArgs,
  PlaywrightTestOptions,
  PlaywrightWorkerArgs,
  PlaywrightWorkerOptions,
  TestType,
} from '@playwright/test';
import {
  type IgnoreRules,
} from '../../helpers/performance/ignore';

/**
 * Options of the check
 */
export type CleanRunOptions = {
  /**
   * Entries that neither fail a test nor get into its baseline, none by default. A value replaces the one of the config as a whole.
   */
  ignore?: IgnoreRules;
};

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
