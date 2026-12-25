import {
  type BudgetUncheckedReason,
} from '../../../types';

/**
 * What the messages say about each reason a rule checked nothing
 */
export const uncheckedReasonDescriptions: Readonly<Record<BudgetUncheckedReason, string>> = {
  'no-match': 'no measured test or step matched the pattern',
  'never-measured': 'the matching tests and steps never measured it',
  'non-numeric': 'every measured value was non-numeric',
};
