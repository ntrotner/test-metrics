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
 * Where budget violations go unless `violationsAs` is set
 */
export const defaultViolationsAs: JunitViolationsAs = 'failure';
