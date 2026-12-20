/**
 * File written by an observer for a test or step, e.g. a trace
 */
export type ArtifactLink = {
  caseId: string;

  /**
   * Name of the test or step
   */
  step: string;

  /**
   * Metric that holds the path of the file
   */
  metric: string;
  file: string;
};

/**
 * Data and sections of the chart page
 */
export type ChartPage = {
  /**
   * Embed Chart.js instead of loading it from the CDN
   */
  inlineAssets: boolean;
  testNames: string[];
  uniqueMetrics: string[];

  /**
   * Data points of every test, serialized for the script of the page
   */
  chartDataJson: string;

  /**
   * Summary of the metrics of the first test, serialized for the script of the page
   */
  metricsSummaryJson: string;
  metricsComparisonSection: string;
  artifactsSection: string;
};
