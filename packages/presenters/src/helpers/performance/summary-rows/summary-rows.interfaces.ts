import {
  type ResultRow,
} from '../result-rows';

/**
 * Merged measurements of a test or step
 */
export type SummaryRow = ResultRow;

/**
 * A test or step in order of execution, keyed like the entities of the comparison presenter
 */
export type OrderedSummaryRow = {
  row: SummaryRow;

  /**
   * Key of the test (its case id) or step (`<case id>|<name>|<occurrence>`), with repeats keyed by their first repeat
   */
  key: string;

  /**
   * Index of the repeat with `repeatEach`, only if the test ran more than once
   */
  repeat?: number | undefined;

  /**
   * How many rows of the same test with the same name came before this one, 0 for the first
   */
  occurrence: number;
};

/**
 * Repeat index of a test and the case id of its first repeat
 */
export type SummaryRepeat = {
  index: number;
  firstCaseId: string;
};
