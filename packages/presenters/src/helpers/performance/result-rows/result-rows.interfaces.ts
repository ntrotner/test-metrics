import {
  type TargetMetric,
} from '@test-metrics/core';

/**
 * Merged measurements of a test or step
 */
export type ResultRow = {
  caseId: string;
  stepId: string;
  name: string;
  isTest: boolean;

  /**
   * Unix timestamp in milliseconds of the earliest start
   */
  start: number;

  /**
   * Unix timestamp in milliseconds of the latest end
   */
  end: number;

  /**
   * Latest stop value per metric, preferring pages over other targets
   */
  values: Record<string, number>;

  /**
   * Information about the run, recorded on the test
   */
  metadata?: Record<string, string> | undefined;

  /**
   * Index of the repeat with `repeatEach`, recorded on the test
   */
  repeatEachIndex?: number | undefined;
};

/**
 * How a caller extends the rows of a chunk merge
 */
export type ResultRowCallbacks<Row extends ResultRow> = {
  /**
   * Extend the first measurement of a test or step to a row
   */
  createRow: (row: ResultRow) => Row;

  /**
   * Take the metric values of the stop measurements of a chunk into its row
   */
  collectValues: (row: Row, stopMetrics: TargetMetric[]) => void;
};
