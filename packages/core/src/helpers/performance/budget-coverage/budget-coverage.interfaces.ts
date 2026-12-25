import {
  type BudgetIdentity,
} from '../../../types';

/**
 * How many executions of a test or step a rule could check
 */
export type IdentityCoverage = {
  identity: BudgetIdentity;
  executions: number;

  /**
   * Executions without a finite value
   */
  uncheckedExecutions: number;
};
