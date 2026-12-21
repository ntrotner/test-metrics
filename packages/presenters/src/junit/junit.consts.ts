import {
  type JunitViolationsAs,
} from './junit.interfaces';

/**
 * Indentation of one level of the XML
 */
export const junitIndent = '  ';

/**
 * Name of the test suites unless `title` is set
 */
export const defaultJunitTitle = 'Performance report';

/**
 * Metrics of every testcase unless `metrics` is set, the same as the columns of the markdown summary
 */
export const defaultJunitMetrics = ['largestContentfulPaint', 'totalBlockingTime', 'JSHeapUsedSize', 'totalNetworkTransferSize'];

/**
 * Where budget violations go unless `violationsAs` is set
 */
export const defaultViolationsAs: JunitViolationsAs = 'failure';
