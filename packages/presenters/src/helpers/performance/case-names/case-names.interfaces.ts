import {
  type OrderedSummaryRow,
} from '../summary-rows';

/**
 * Classname and name of a test or step, unique as a pair within a report
 */
export type CaseName = {
  classname: string;
  name: string;
};

/**
 * A test or step in order of execution with its unique classname and name
 */
export type NamedSummaryRow = OrderedSummaryRow & CaseName;
