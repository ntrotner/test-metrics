import {
  defineConfig,
} from '@playwright/test';

/**
 * Runs in the scratch folder of `e2e.mjs`, next to the installed tarball
 */
export default defineConfig({
  testDir: '.',
  outputDir: 'test-results',
  // A check that needs a second attempt is flaky, which the suite has to show
  retries: 0,
  workers: 1,
  reporter: [['list'], ['json', {outputFile: 'results.json'}]],
  projects: [
    {name: 'chromium'},
    // Tracing keeps handles and snapshots of the page of its own
    {name: 'trace', grep: /@trace/, use: {trace: 'on'}},
  ],
});
