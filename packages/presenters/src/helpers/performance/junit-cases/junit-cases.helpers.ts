import {
  type BudgetViolation,
  formatBudgetViolation,
  millisecondsPerSecond,
} from '@test-metrics/core';
import {
  formatMetricValue,
} from '../format-metric-value';
import {
  freeTestName,
  nameCases,
} from '../case-names';
import {
  type SummaryRow,
  testTitle,
} from '../summary-rows';
import {
  budgetCaseName,
  budgetViolationType,
  durationName,
} from './junit-cases.consts';
import {
  type JunitCase,
  type JunitCasesInput,
  type JunitViolationsAs,
} from './junit-cases.interfaces';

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
    time: duration / millisecondsPerSecond,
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
 * Testcases of a JUnit report, one per test and step in order of execution, named by `nameCases`.
 * A violation goes to every test and step of the title it names, or to a last `Budget` testcase if it names none.
 *
 * @param input rows, violations and options of the report
 */
export function buildJunitCases(input: JunitCasesInput): JunitCase[] {
  const named = nameCases(input.rows);
  const matched = new Set<BudgetViolation>();
  const cases = named.map(({row, classname, name}) => {
    const violations = input.violations.filter(violation => namesRow(violation, row));
    for (const violation of violations) {
      matched.add(violation);
    }

    return withViolations(caseOf(row, {classname, name}, input.metrics), violations, input.violationsAs);
  });

  const unmatched = input.violations.filter(violation => !matched.has(violation));
  if (unmatched.length === 0) {
    return cases;
  }

  const name = freeTestName(named, budgetCaseName);
  const budgetCase = {
    classname: name, name, time: 0, isTest: false, properties: [], failures: [], systemOut: [],
  };
  return [...cases, withViolations(budgetCase, unmatched, input.violationsAs)];
}
