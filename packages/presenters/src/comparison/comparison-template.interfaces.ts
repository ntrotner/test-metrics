import {
  type LongAnimationFrameScript,
  type RunSummary,
  type WebVitalsAttribution,
} from './comparison.interfaces';

/**
 * Sorting and labeling of the runs on the x-axis of the timeline chart
 */
export type RunAxis = {
  sortValue: (run: RunSummary) => number;
  label: (run: RunSummary) => string;

  /**
   * Embed Chart.js instead of loading it from the CDN, defaults to true
   */
  inlineAssets?: boolean;
};

/**
 * Data embedded into the visual report
 */
export type EmbeddedData = {
  currentRunId: string | undefined;
  runs: Array<{id: string; label: string}>;
  steps: Array<{key: string; name: string; kind: string; attribution?: WebVitalsAttribution | undefined; scripts?: LongAnimationFrameScript[] | undefined}>;
  metrics: Array<{name: string; label: string; unit: string}>;
  thresholds: Record<string, {good: number; poor: number}>;
  bandPercentile: number;
  values: Record<string, Record<string, Array<{median: number; lower: number; upper: number; observations: number} | undefined>>>;
};
