import {
  type BudgetViolation,
} from '@test-metrics/core';
import {
  type OrderedSummaryRow,
} from '../summary-rows';

/**
 * Where budget violations go: a `<failure>` of the testcase, or lines of its `<system-out>`
 */
export type JunitViolationsAs = 'failure' | 'system-out';

/**
 * Value of a metric as a property of a testcase, unformatted
 */
type JunitProperty = {
  name: string;
  value: string;
};

/**
 * Budget violation reported as a failure of a testcase
 */
type JunitFailure = {
  message: string;
  type: string;
};

/**
 * A testcase of the JUnit report, unique by classname and name within the file
 */
export type JunitCase = {
  classname: string;
  name: string;

  /**
   * Duration in seconds, unrounded
   */
  time: number;

  /**
   * Whether the case is a test, whose time counts for the suite, rather than a step or the synthetic budget case
   */
  isTest: boolean;
  properties: JunitProperty[];
  failures: JunitFailure[];
  systemOut: string[];
};

/**
 * Rows and violations of a run to turn into testcases
 */
export type JunitCasesInput = {
  rows: OrderedSummaryRow[];
  violations: BudgetViolation[];

  /**
   * Metrics written as properties and in system-out, in this order after the duration
   */
  metrics: string[];
  violationsAs: JunitViolationsAs;
};
