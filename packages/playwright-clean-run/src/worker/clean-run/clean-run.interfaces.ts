import type {
  BrowserContext,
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
  type CleanRunCheck,
} from '../../helpers/performance/custom-check';
import {
  type IgnoreRules,
} from '../../helpers/performance/ignore';

/**
 * Options of the check. A value replaces the one of the config as a whole, so one with only `ignore` also drops its `extraKinds` and `observe`.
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
  /**
   * `true` logs new entries and annotates the test with them (`clean-run-observed`) instead of failing it, `false` by default. No baseline is
   * written or deleted then, also not with `UPDATE_CLEAN_RUN_BASELINE=1`. A run that cannot be judged still fails.
   */
  observe?: boolean;
};

/**
 * Options of the test, for `use` in the config and `test.use()`
 */
export type CleanRunTestOptions = {
  /**
   * `false` turns the check off, e.g. for a test that loads no page or a browser other than Chromium
   */
  cleanRun: false | CleanRunOptions;
  /**
   * Checks of your own, named `namespace:kind`, none by default. What they report fails a passing test and is accepted in its baseline
   * like the built-in entries, masked in the same way. `test.use()` replaces the checks of the config as a whole. An invalid name or
   * value fails the test before it starts, and a check that throws, returns a promise or reports something else than a finding fails
   * it at the end, also with `observe`. Not looked at with `cleanRun: false`.
   *
   * @example
   * test.use({
   *   cleanRunChecks: {
   *     'shop:slow-response': (context, report) => {
   *       context.on('requestfinished', request => {
   *         if (request.timing().responseEnd > 1000) {
   *           report({url: request.url(), detail: 'took more than a second'});
   *         }
   *       });
   *     },
   *   },
   * });
   */
  cleanRunChecks: Record<`${string}:${string}`, CleanRunCheck>;
};

/**
 * Fixture of the test, which judges it as well
 */
export type CleanRunTestFixtures = {
  /**
   * Checks a further context together with the one of the fixture `context`: the same entries, options and baseline. Call it
   * right after `browser.newContext()`, as it throws once a page of the context left `about:blank`, and in the test whose
   * context it is, as it throws after that test was judged. Does nothing for a context that is watched already, and with `cleanRun: false`.
   *
   * @example
   * test('shares the cart', async ({browser, watchContext}) => {
   *   const guest = await browser.newContext();
   *   watchContext(guest);
   * });
   */
  watchContext: (context: BrowserContext) => void;
};

/**
 * The test with its options and its fixture
 */
export type CleanRunTest = TestType<
  PlaywrightTestArgs & PlaywrightTestOptions & CleanRunTestOptions & CleanRunTestFixtures,
  PlaywrightWorkerArgs & PlaywrightWorkerOptions
>;
