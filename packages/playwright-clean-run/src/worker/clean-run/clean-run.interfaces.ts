import type {
  PlaywrightTestArgs,
  PlaywrightTestOptions,
  PlaywrightWorkerArgs,
  PlaywrightWorkerOptions,
  TestType,
} from '@playwright/test';
import {
  type OptInKind,
} from '../../helpers/performance/clean-run-entry';
import {
  type IgnoreRules,
} from '../../helpers/performance/ignore';

/**
 * Options of the check. A value replaces the one of the config as a whole, so one with only `ignore` also drops its `extraKinds`.
 */
export type CleanRunOptions = {
  /**
   * Entries that neither fail a test nor get into its baseline, none by default
   */
  ignore?: IgnoreRules;
  /**
   * Kinds that are off by default to check as well: `console-warning` is a `console.warn()` of the page, `unexpected-host` a request
   * to an origin that is neither the one of `baseURL` nor of a document the main frame of a page loaded. An unknown one fails the
   * test before it starts.
   */
  extraKinds?: OptInKind[];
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
