import {defineConfig, devices} from '@playwright/test';
import {performanceOptions} from './performance-options.app-state';

export default defineConfig({
  testDir: './tests-app-state',
  workers: 1,
  reporter: [
    ['list'],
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
