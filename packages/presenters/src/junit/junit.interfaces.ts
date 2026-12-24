import {
  type JunitCase,
  type JunitViolationsAs,
} from '../helpers/performance/junit-cases';

export type {
  JunitViolationsAs,
} from '../helpers/performance/junit-cases';

/**
 * Options for the JUnit presenter
 */
export type JunitPresenterOptions = {
  outputDir: string;
  outputFile: string;
  /**
   * Metrics written as properties and in system-out of every testcase, besides the duration.
   * Defaults to `largestContentfulPaint`, `totalBlockingTime`, `JSHeapUsedSize` and `totalNetworkTransferSize`.
   */
  metrics?: string[];
  /**
   * Name of the test suites. Defaults to `Performance report`.
   */
  title?: string;
  /**
   * Where budget violations go: a `<failure>` of the testcase they name (the default), which shows a test Playwright passed as failed,
   * or lines of its `<system-out>`.
   */
  violationsAs?: JunitViolationsAs;
};

/**
 * Name and testcases of a JUnit report
 */
export type JunitReport = {
  title: string;
  cases: JunitCase[];
};
