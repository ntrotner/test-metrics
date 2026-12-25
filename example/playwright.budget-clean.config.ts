import {defineConfig, devices} from '@playwright/test';
import {performanceOptions} from './performance-options.budget-clean';

export default defineConfig({
  testDir: './tests-budget-clean',
  workers: 1,
  reporter: [
    ['list'],
    // Lets the e2e suite check that every test passed
    ['json', {outputFile: 'example-budget-clean-results.json'}],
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
