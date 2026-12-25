/**
 * What of a budget evaluation fails the run, and is therefore an error instead of a warning
 */
export type BudgetFailure = {
  /**
   * Whether the violations fail the run
   */
  failViolations: boolean;

  /**
   * Whether the rules that checked nothing fail the run, partly unchecked rules never do
   */
  failUnchecked: boolean;
};
