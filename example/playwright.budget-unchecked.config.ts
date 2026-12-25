import {defineConfig, devices} from '@playwright/test';
import {performanceOptions} from './performance-options.budget-unchecked';

export default defineConfig({
  testDir: './tests-budget-unchecked',
  workers: 1,
  reporter: [
    ['list'],
    // Lets the e2e suite tell an unchecked budget rule from a failing test
    ['json', {outputFile: 'example-budget-unchecked-results.json'}],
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
