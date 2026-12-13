import {defineConfig, devices} from '@playwright/test';
import {performanceOptions} from './performance-options.budget-failure';

export default defineConfig({
  testDir: './tests-budget-failure',
  globalSetup: './tests-budget-failure/global-setup',
  workers: 1,
  reporter: [
    ['list'],
    // Lets the e2e suite tell a budget violation from a failing test
    ['json', {outputFile: 'example-budget-failure-results.json'}],
    ['playwright-performance-reporter', performanceOptions],
  ],
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
      },
    },
  ],
});
