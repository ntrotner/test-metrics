import {defineConfig, devices} from '@playwright/test';
import {performanceOptions} from './performance-options.budget-partial';

export default defineConfig({
  testDir: './tests-budget-partial',
  workers: 1,
  reporter: [
    ['list'],
    // Lets the e2e suite check that every test passed
    ['json', {outputFile: 'example-budget-partial-results.json'}],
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
