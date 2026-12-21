import {
  type OrderedSummaryRow,
} from '../helpers/performance/summary-rows';

/**
 * Options for the CSV presenter
 */
export type CsvPresenterOptions = {
  outputDir: string;
  outputFile: string;
  /**
   * Metrics written as rows of every test and step, besides the duration.
   * Defaults to `largestContentfulPaint`, `totalBlockingTime`, `JSHeapUsedSize` and `totalNetworkTransferSize`.
   */
  metrics?: string[];
};

/**
 * Tests and steps of a run and the metrics to write of each
 */
export type CsvReport = {
  rows: OrderedSummaryRow[];

  /**
   * Metrics written in this order after the duration, skipped where a row lacks them
   */
  metrics: string[];
};
