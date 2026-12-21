import {
  type BudgetViolation,
  formatBudgetViolation,
  millisecondsPerSecond,
} from '@test-metrics/core';
import {
  formatMetricValue,
} from '../format-metric-value';
import {
  type OrderedSummaryRow,
  type SummaryRow,
  repeatLabel,
  testTitle,
} from '../summary-rows';
import {
  budgetCaseName,
  budgetViolationType,
  durationName,
  firstDuplicateNumber,
  timePrecision,
  unknownTestTitle,
} from './junit-cases.consts';
import {
  type JunitCase,
  type JunitCasesInput,
  type JunitViolationsAs,
} from './junit-cases.interfaces';

/**
 * The name itself if its classname doesn't have it yet, else the first free `name (n)` from 2 on.
 * Marks the returned name as taken.
 *
 * @param taken pairs of classname and name already in the file, so every testcase of the file is unique
 * @param classname classname of the testcase, undefined for a test, whose classname is its name
 * @param name preferred name of the testcase
 */
function uniqueName(taken: Set<string>, classname: string | undefined, name: string): string {
  const keyOf = (candidate: string) => `${classname ?? candidate}\n${candidate}`;
  let candidate = name;
  for (let number = firstDuplicateNumber; taken.has(keyOf(candidate)); number++) {
    candidate = `${name} (${number})`;
  }

  taken.add(keyOf(candidate));
  return candidate;
}

/**
 * Preferred name of a row: tests with their repeat, steps with their occurrence within the test
 *
 * @param ordered test or step in order of execution
 */
function preferredName({row, repeat, occurrence}: OrderedSummaryRow): string {
  const title = testTitle(row);
  if (row.isTest) {
    return repeatLabel(title, repeat);
  }

  return occurrence > 0 ? `${title} (${occurrence + 1})` : title;
}

/**
 * Testcase of a row with its duration and the selected metrics it has, without violations
 *
 * @param row merged test or step
 * @param names unique classname and name of the testcase
 * @param metrics metrics to write after the duration
 */
function caseOf(row: SummaryRow, names: Pick<JunitCase, 'classname' | 'name'>, metrics: string[]): JunitCase {
  const duration = row.end - row.start;
  const measured = [{name: durationName, metric: 'entityDuration', value: duration}, ...metrics.flatMap(metric => {
    const value = row.values[metric];
    return value === undefined ? [] : [{name: metric, metric, value}];
  })];

  return {
    ...names,
    time: Number((duration / millisecondsPerSecond).toFixed(timePrecision)),
    isTest: row.isTest,
    properties: measured.map(({name, value}) => ({name, value: String(value)})),
    failures: [],
    systemOut: measured.map(({name, metric, value}) => `${name}: ${formatMetricValue(metric, value)}`),
  };
}

/**
 * Whether a violation names the test or step of a row, by its title with or without the leading ` > `
 *
 * @param violation budget violation, named after the test or step by the budget ledger
 * @param row merged test or step
 */
function namesRow(violation: BudgetViolation, row: SummaryRow): boolean {
  return violation.name === row.name || violation.name === testTitle(row);
}

/**
 * Add the violations to a testcase as failures, or as lines of its system-out
 *
 * @param testcase testcase the violations belong to
 * @param violations violations of the testcase
 * @param violationsAs where the violations go
 */
function withViolations(testcase: JunitCase, violations: BudgetViolation[], violationsAs: JunitViolationsAs): JunitCase {
  const messages = violations.map(violation => formatBudgetViolation(violation));
  return violationsAs === 'failure'
    ? {...testcase, failures: [...testcase.failures, ...messages.map(message => ({message, type: budgetViolationType}))]}
    : {...testcase, systemOut: [...testcase.systemOut, ...messages]};
}

/**
 * Testcases of a JUnit report, one per test and step in order of execution.
 * A test is its own class, its steps are cases of that class, and steps without a test go to the class `(unknown test)`.
 * A violation goes to every test and step of the title it names, or to a last `Budget` testcase if it names none.
 *
 * @param input rows, violations and options of the report
 */
export function buildJunitCases(input: JunitCasesInput): JunitCase[] {
  const taken = new Set<string>();
  const classnames = new Map<string, string>();
  const matched = new Set<BudgetViolation>();
  const cases = input.rows.map(ordered => {
    const {row} = ordered;
    const violations = input.violations.filter(violation => namesRow(violation, row));
    for (const violation of violations) {
      matched.add(violation);
    }

    if (row.isTest) {
      const name = uniqueName(taken, undefined, preferredName(ordered));
      classnames.set(row.caseId, name);
      return withViolations(caseOf(row, {classname: name, name}, input.metrics), violations, input.violationsAs);
    }

    const classname = classnames.get(row.caseId) ?? unknownTestTitle;
    const testcase = caseOf(row, {classname, name: uniqueName(taken, classname, preferredName(ordered))}, input.metrics);
    return withViolations(testcase, violations, input.violationsAs);
  });

  const unmatched = input.violations.filter(violation => !matched.has(violation));
  if (unmatched.length === 0) {
    return cases;
  }

  const name = uniqueName(taken, undefined, budgetCaseName);
  const budgetCase = {
    classname: name, name, time: 0, isTest: false, properties: [], failures: [], systemOut: [],
  };
  return [...cases, withViolations(budgetCase, unmatched, input.violationsAs)];
}
