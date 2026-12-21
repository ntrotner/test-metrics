import {
  type JunitViolationsAs,
} from './junit.interfaces';

/**
 * Indentation of one level of the XML
 */
export const junitIndent = '  ';

/**
 * Decimals of the time of a testcase or suite in seconds, i.e. milliseconds
 */
export const timePrecision = 3;

/**
 * Name of the test suites unless `title` is set
 */
export const defaultJunitTitle = 'Performance report';

/**
 * Where budget violations go unless `violationsAs` is set
 */
export const defaultViolationsAs: JunitViolationsAs = 'failure';
