/**
 * Merged measurements of a test or step
 */
export type ResultRow = {
  caseId: string;
  stepId: string;
  name: string;
  isTest: boolean;

  /**
   * Unix timestamp in milliseconds of the earliest start
   */
  start: number;

  /**
   * Unix timestamp in milliseconds of the latest end
   */
  end: number;

  /**
   * Latest stop value per metric, preferring pages over other targets
   */
  values: Record<string, number>;

  /**
   * Information about the run, recorded on the test
   */
  metadata?: Record<string, string>;

  /**
   * Index of the repeat with `repeatEach`, recorded on the test
   */
  repeatEachIndex?: number;
};
