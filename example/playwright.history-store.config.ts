import {defineConfig, devices} from '@playwright/test';
import {performanceOptions} from './history-store';

export default defineConfig({
  testDir: './tests-history-store',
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
