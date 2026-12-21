/**
 * Cells of the first row of the file
 */
export const csvHeader = ['test', 'step', 'metric', 'value', 'unit'];

/**
 * Metric cell of the duration row, named like the duration property of the JUnit report
 */
export const csvDurationName = 'duration';

/**
 * Metrics of every test and step unless `metrics` is set, the same as the columns of the markdown summary
 */
export const defaultCsvMetrics = ['largestContentfulPaint', 'totalBlockingTime', 'JSHeapUsedSize', 'totalNetworkTransferSize'];
