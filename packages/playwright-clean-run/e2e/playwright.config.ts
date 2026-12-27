import {
  defineConfig,
} from '@playwright/test';
import {
  customChecks,
} from './custom-checks';
import {
  type CleanRunTestOptions,
} from 'playwright-clean-run';

/**
 * Runs in the scratch folder of `e2e.mjs`, next to the installed tarball
 */
export default defineConfig<CleanRunTestOptions>({
  testDir: '.',
  outputDir: 'test-results',
  // A check that needs a second attempt is flaky, which the suite has to show
  retries: 0,
  workers: 1,
  reporter: [['list'], ['json', {outputFile: 'results.json'}]],
  // eslint-disable-next-line @typescript-eslint/naming-convention -- the name of the option is Playwright's
  use: {baseURL: 'http://clean-run.test'},
  projects: [
    {name: 'chromium'},
    {name: 'mobile chrome', grep: /@projects/},
    // The patterns have to reach the worker as they are
    {name: 'ignoring', grep: /@ignoring/, use: {cleanRun: {ignore: {message: [/^the cart/gi]}}}},
    {name: 'off', grep: /@off/, use: {cleanRun: false}},
    // The functions have to reach the worker
    {name: 'checks', grep: /@checks/, use: {cleanRunChecks: customChecks}},
  ],
});
