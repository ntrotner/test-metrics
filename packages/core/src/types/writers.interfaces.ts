import {
  type BudgetResolutionInput,
  type BudgetRuleResolution,
  type BudgetSkip,
  type BudgetUnchecked,
  type BudgetViolation,
  type ResultAccumulator,
} from '.';

export type PresenterWriter = {
  /**
   * Create new entry of an object
   *
   * @param content
   */
  write(content: ResultAccumulator): Promise<boolean>;

  /**
   * Finish json stream
   */
  close(): Promise<boolean>;

  /**
   * Delete created target
   */
  delete(): Promise<boolean>;

  /**
   * Receive the budget violations of the run, before `close` is called. Only called if budgets are configured.
   *
   * @param violations violations of all budget rules, empty if every budget is met
   */
  onBudgetViolations?(violations: BudgetViolation[]): Promise<void>;

  /**
   * Receive the relative budget rules, or their tests and steps, that were skipped for lack of a baseline,
   * before `close` is called. Only called if budgets are configured.
   *
   * @param skipped skipped rules, empty if every rule was checked
   */
  onBudgetSkipped?(skipped: BudgetSkip[]): Promise<void>;

  /**
   * Receive the budget rules that checked nothing or only part of the executions, before `close` is called.
   * Only called if budgets are configured.
   *
   * @param unchecked unchecked and partly unchecked rules, empty if every rule was checked
   */
  onBudgetUnchecked?(unchecked: BudgetUnchecked[]): Promise<void>;

  /**
   * Resolve the baselines of relative budget rules from previous runs, before the budgets are evaluated.
   * Only called if relative budget rules are configured.
   *
   * @param input rules, final metrics and measurement conditions of the current run
   * @returns one entry per rule, undefined for static rules
   */
  resolveBudgetRules?(input: BudgetResolutionInput): Promise<Array<BudgetRuleResolution | undefined>>;
};
