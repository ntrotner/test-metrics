import {
  type BudgetExecution,
  type BudgetIdentity,
  type BudgetRule,
  type BudgetUnchecked,
  type BudgetUncheckedDetails,
  type BudgetUncheckedReason,
} from '../../../types';
import {
  budgetIdentityKey,
  globToRegExp,
} from '../budget';
import {
  maxNamedIdentities,
  uncheckedReasonDescriptions,
} from './budget-coverage.consts';
import {
  type IdentityCoverage,
} from './budget-coverage.interfaces';

/**
 * Why a rule checked nothing, undefined if an execution has a finite value
 *
 * @param matching executions whose name matches the pattern of the rule
 * @param metricName metric of the rule
 */
function uncheckedReasonOf(matching: BudgetExecution[], metricName: string): BudgetUncheckedReason | undefined {
  if (matching.length === 0) {
    return 'no-match';
  }

  const metrics = matching.flatMap(execution => execution.metrics);
  if (!metrics.some(metric => Object.hasOwn(metric, metricName))) {
    return 'never-measured';
  }

  return matching.some(execution => hasValue(execution, metricName)) ? undefined : 'non-numeric';
}

/**
 * Whether any observer of the execution measured a finite value
 *
 * @param execution stopped run of a test or step
 * @param metricName metric of a rule
 */
function hasValue(execution: BudgetExecution, metricName: string): boolean {
  return execution.metrics.some(metric => Object.hasOwn(metric, metricName) && Number.isFinite(metric[metricName]));
}

/**
 * Tests and steps that have a value in some executions and none in others. One without any value is left out, as
 * a pattern like `*` also matches steps that legitimately never measure the metric.
 *
 * @param matching executions whose name matches the pattern of the rule
 * @param metricName metric of the rule
 */
function partlyCoveredIdentities(matching: BudgetExecution[], metricName: string): IdentityCoverage[] {
  const coverages = new Map<string, IdentityCoverage>();
  for (const execution of matching) {
    const key = budgetIdentityKey(execution);
    const coverage = coverages.get(key) ?? {identity: {name: execution.name, testName: execution.testName}, executions: 0, uncheckedExecutions: 0};
    coverages.set(key, {
      ...coverage,
      executions: coverage.executions + 1,
      uncheckedExecutions: coverage.uncheckedExecutions + (hasValue(execution, metricName) ? 0 : 1),
    });
  }

  return [...coverages.values()].filter(({executions, uncheckedExecutions}) => uncheckedExecutions > 0 && uncheckedExecutions < executions);
}

/**
 * What a rule did not check, undefined if nothing is missing
 *
 * @param executions every stopped run of a test or step
 * @param rule budget rule from the options
 */
function uncheckedDetailsOf(executions: BudgetExecution[], rule: BudgetRule): BudgetUncheckedDetails | undefined {
  const namePattern = globToRegExp(rule.namePattern ?? '*');
  const matching = executions.filter(execution => namePattern.test(execution.name));
  const reason = uncheckedReasonOf(matching, rule.metric);
  if (reason !== undefined) {
    return {kind: 'unchecked', reason};
  }

  const affected = partlyCoveredIdentities(matching, rule.metric);
  return affected.length === 0
    ? undefined
    : {
      kind: 'partly-unchecked',
      executions: affected.reduce((total, coverage) => total + coverage.executions, 0),
      uncheckedExecutions: affected.reduce((total, coverage) => total + coverage.uncheckedExecutions, 0),
      identities: affected.map(({identity}) => identity),
    };
}

/**
 * Budget rules that checked nothing or only part of the executions, so a renamed step or a removed observer can't switch
 * a budget off unnoticed. A relative rule that only lacks a baseline has values and is not among them.
 *
 * @param executions every stopped run of a test or step, also those without metrics
 * @param rules budget rules from the options
 * @returns at most one entry per rule, in the order of the rules
 */
export function uncheckedBudgetRules(executions: BudgetExecution[], rules: BudgetRule[]): BudgetUnchecked[] {
  return rules.flatMap(rule => {
    const details = uncheckedDetailsOf(executions, rule);
    return details === undefined
      ? []
      : [{
        metric: rule.metric, namePattern: rule.namePattern ?? '*', aggregate: rule.aggregate, ...details,
      }];
  });
}

/**
 * Quoted name of a test or step, after the name of its test
 *
 * @param identity test or step of a rule
 */
function formatIdentity({name, testName}: BudgetIdentity): string {
  return testName && testName !== name ? `"${testName} > ${name}"` : `"${name}"`;
}

/**
 * Human readable description of a rule that checked nothing or only part of the executions
 *
 * @param unchecked rule without a value for all or some executions
 */
export function formatBudgetUnchecked(unchecked: BudgetUnchecked): string {
  const aggregate = unchecked.aggregate && unchecked.aggregate !== 'each' ? ` ${unchecked.aggregate}` : '';
  const scope = `metric "${unchecked.metric}"${aggregate} of tests matching "${unchecked.namePattern}"`;
  if (unchecked.kind === 'unchecked') {
    return `Budget rule unchecked: ${scope}: ${uncheckedReasonDescriptions[unchecked.reason]}`;
  }

  const {executions, uncheckedExecutions, identities} = unchecked;
  const names = identities.slice(0, maxNamedIdentities).map(identity => formatIdentity(identity)).join(', ');
  const others = identities.length > maxNamedIdentities ? ` and ${identities.length - maxNamedIdentities} more` : '';
  return `Budget rule partly unchecked: ${scope}: ${uncheckedExecutions} of ${executions} execution(s) without a value (tests: ${names}${others})`;
}
