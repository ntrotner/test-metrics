import type {CDP, ChromiumMeasurePlugin, ChromiumMetricObserver, Metric, SnapshotRecorder} from 'playwright-performance-reporter';

/**
 * Example observer that records the title and headings of the page as the snapshot `pageSummary`, as the
 * structure has no place in the numeric metrics. Snapshots are recorded only with `snapshots: {enabled: true}`.
 */
export class PageSummary implements ChromiumMetricObserver {
  public readonly name = 'pageSummary';
  // fallow-ignore-next-line unused-class-member -- the reporter reads it through the ChromiumMetricObserver type
  public readonly plugins: ChromiumMeasurePlugin[] = [];

  public async onStart(): Promise<void> {}

  public async onSampling(): Promise<void> {}

  public async onStop(accumulator: Metric, client: CDP.Client, snapshots: SnapshotRecorder): Promise<void> {
    const {result} = await client.Runtime.evaluate({
      expression: String.raw`({title: document.title, headings: [...document.querySelectorAll("h1, h2")].map(heading => heading.textContent.replace(/\s+/g, " ").trim())})`,
      returnByValue: true,
    });
    accumulator.pageTitleLength = String(result.value?.title ?? '').length;
    snapshots.recordSnapshot('pageSummary', result.value);
  }
}
