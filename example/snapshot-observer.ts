import type {CDP, ChromiumMetricObserver, Metric, SnapshotRecorder} from 'playwright-performance-reporter';

/**
 * Example observer that records the title and headings of the page as the snapshot `pageSummary`, as the
 * structure has no place in the numeric metrics. Snapshots are recorded only with `snapshots: {enabled: true}`.
 */
export const pageSummary: ChromiumMetricObserver = {
  name: 'pageSummary',
  plugins: [],

  async onStart(): Promise<void> {},

  async onSampling(): Promise<void> {},

  async onStop(_accumulator: Metric, client: CDP.Client, snapshots: SnapshotRecorder): Promise<void> {
    const {result} = await client.Runtime.evaluate({
      expression: String.raw`({title: document.title, headings: [...document.querySelectorAll("h1, h2")].map(heading => heading.textContent.replace(/\s+/g, " ").trim())})`,
      returnByValue: true,
    });
    snapshots.recordSnapshot('pageSummary', result.value);
  },
};
