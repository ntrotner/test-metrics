import {
  type BudgetEvaluation,
  type BudgetExecution,
  type BudgetOptions,
  type BudgetRule,
  type BudgetRuleResolution,
  type BudgetSample,
  type PresenterWriter,
  type ResultAccumulator,
  Logger,
  evaluateBudgetRules,
  isRelativeBudgetRule,
  testCaseParent,
  uncheckedBudgetRules,
  unthrottledDescription,
  validateBudgetRules,
} from '@test-metrics/core';
import {
  type BudgetFailure,
  logBudgetEvaluation,
} from '../../platform/budget-log';
import {
  resolutionsFor,
} from '../budget-resolution';
import {
  budgetExecutionsOf,
  budgetSamplesOf,
} from '../budget-samples';
import {
  type BudgetVerdict,
} from './budget-ledger.interfaces';

/**
 * Whether the budgets fail the run: on a violation or a rule that checked nothing, but never on a partly unchecked rule
 *
 * @param evaluation violations, skipped and unchecked rules
 * @param failure what fails the run
 */
function failsRunOn({violations, unchecked = []}: BudgetEvaluation, failure: BudgetFailure): boolean {
  return (failure.failViolations && violations.length > 0) || (failure.failUnchecked && unchecked.some(({kind}) => kind === 'unchecked'));
}

/**
 * Keeps what the budgets of a run are evaluated against at its end: the final metrics of the tests and steps,
 * the names that group the repeats of a test, and the conditions that relative rules select their baseline for
 */
export class BudgetLedger {
  /**
   * Final metrics of tests and steps, without large payloads like heap dumps
   */
  private readonly samples: BudgetSample[] = [];

  /**
   * Every stopped run of a test or step with its budget metrics, also without any, which tells what the rules checked
   */
  private readonly executions: BudgetExecution[] = [];

  /**
   * Maps unique playwright test ids to the name of the test
   */
  private readonly testNames = new Map<string, string>();

  /**
   * Conditions of the first test that recorded them
   */
  private runCondition: string | undefined;

  /**
   * @param budgets budgets of the options, validated here so an invalid rule fails before the first test
   */
  constructor(private readonly budgets: BudgetOptions | undefined) {
    if (budgets) {
      validateBudgetRules(budgets.rules);
    }
  }

  /**
   * Name a test, so the samples of its repeats and retries share it
   *
   * @param testId id Playwright gives the test, shared by its repeats and retries
   * @param name title path the samples are grouped by
   */
  public nameTest(testId: string, name: string): void {
    this.testNames.set(testId, name);
  }

  /**
   * Keep the conditions of the first chunk that has them, which relative rules select their baseline for
   *
   * @param content chunk written to the presenters
   */
  public noteRunCondition(content: ResultAccumulator): void {
    this.runCondition ??= Object.values(content)
      .map(steps => steps[testCaseParent]?.conditions?.description)
      .find(description => typeof description === 'string');
  }

  /**
   * Keep the metrics that the budget rules refer to, called once per attempt of a test or step
   *
   * @param chunks everything measured in the attempt, so its chunks can be told apart from those of a retry
   */
  public record(chunks: ResultAccumulator[]): void {
    if (!this.budgets) {
      return;
    }

    const budgetMetrics = this.budgets.rules.map(rule => rule.metric);
    this.samples.push(...chunks.flatMap(chunk => budgetSamplesOf(chunk, budgetMetrics, this.testNames)));
    this.executions.push(...budgetExecutionsOf(chunks, budgetMetrics, this.testNames));
  }

  /**
   * Evaluate and log the budgets of the run
   *
   * @param presenters presenters of the reporter, the first that resolves baselines serves the relative rules
   * @param annotate whether to also write the violations, skipped and unchecked rules as GitHub Actions annotations
   * @param canFailUnchecked false if the run can't tell that a rule checks nothing, e.g. one shard of it, so `onUnchecked` only warns
   * @returns undefined without budgets or when the evaluation failed, which is logged
   */
  public async evaluate(presenters: PresenterWriter[], annotate: boolean, canFailUnchecked = true): Promise<BudgetVerdict | undefined> {
    if (!this.budgets) {
      return undefined;
    }

    try {
      const failure = {
        failViolations: (this.budgets.onViolation ?? 'fail') === 'fail',
        failUnchecked: canFailUnchecked && this.budgets.onUnchecked === 'fail',
      };
      const {rules} = this.budgets;
      const evaluation = {
        ...evaluateBudgetRules(this.samples, rules, await this.resolveBudgetRules(rules, presenters)),
        unchecked: uncheckedBudgetRules(this.executions, rules),
      };
      logBudgetEvaluation(evaluation, failure, annotate);
      return {evaluation, failsRun: failsRunOn(evaluation, failure)};
    } catch (error) {
      Logger.error('Error evaluating budgets', String(error));
      return undefined;
    }
  }

  /**
   * Baselines of the relative budget rules from the first presenter that resolves them, e.g. the comparison presenter.
   * A rule without baselines is skipped, so a failing presenter can't stop the other rules from being enforced.
   *
   * @param rules budget rules from the options
   * @param presenters presenters of the reporter
   */
  private async resolveBudgetRules(rules: BudgetRule[], presenters: PresenterWriter[]): Promise<Array<BudgetRuleResolution | undefined>> {
    if (!rules.some(rule => isRelativeBudgetRule(rule))) {
      return [];
    }

    const condition = this.runCondition ?? unthrottledDescription;
    const resolver = presenters.find(presenter => presenter.resolveBudgetRules !== undefined);
    let resolutions: unknown = [];
    let reason = 'No presenter resolves baselines, configure the comparisonPresenter';
    if (resolver?.resolveBudgetRules) {
      try {
        resolutions = await resolver.resolveBudgetRules({rules, samples: this.samples, condition});
        reason = 'No baseline was resolved';
      } catch (error) {
        reason = `Resolving the baselines failed: ${String(error)}`;
      }
    }

    return resolutionsFor(rules, resolutions, {condition, reason});
  }
}
