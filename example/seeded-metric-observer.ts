import type {CDP, ChromiumMetricObserver, Metric, SnapshotRecorder} from 'playwright-performance-reporter';

declare global {
  interface Window {
    __seedBudgetMetric?: boolean;
  }
}

/**
 * Example observer that measures `exampleSeededMetric` only while the page sets `window.__seedBudgetMetric`, so a test
 * decides which of its steps lose the metric
 */
export const seededMetric: ChromiumMetricObserver = {
  name: 'exampleSeededMetric',
  plugins: [],

  async onStart(): Promise<void> {},

  async onSampling(): Promise<void> {},

  async onStop(accumulator: Metric, client: CDP.Client, _snapshots: SnapshotRecorder): Promise<void> {
    const {result} = await client.Runtime.evaluate({expression: 'window.__seedBudgetMetric === true', returnByValue: true});
    if (result.value === true) {
      accumulator.exampleSeededMetric = 1;
    }
  },
};
