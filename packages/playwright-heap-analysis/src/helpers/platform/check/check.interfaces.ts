import {
  type RetentionAllowances,
} from '../../performance/retention-verdict/retention-verdict.interfaces';

/**
 * The flow to check for objects it retains
 */
export type RetentionCheckOptions = {
  /**
   * Label of the check, printed and stored as given; the output files are named after it, so it is unique in a test
   */
  name: string;

  /**
   * Leaves the page as it found it, e.g. opens and closes a dialog, without a reload or a navigation
   */
  flow: () => Promise<void>;

  /**
   * How often the flow runs between the snapshots, 10 by default; a class fails when it grows by as many objects,
   * unless `allow` tolerates more
   */
  repetitions?: number | undefined;

  /**
   * Known growth to tolerate per repetition, nothing by default: of single classes, whose keys are the exact names a failure prints,
   * and of the detached DOM nodes in total. A class or total fails when it grows by more
   */
  allow?: RetentionAllowances | undefined;

  /**
   * Keeps the heap snapshots of a passed check, which are deleted by default; those of a failed one always stay
   */
  keepSnapshots?: boolean | undefined;
};

/**
 * What a passed check leaves in the output folder of the test
 */
export type RetentionCheckResult = {
  repetitions: number;

  /**
   * JSON file with the name, the repetitions and the version of the browser
   */
  manifestPath: string;

  /**
   * Heap snapshots, which hold all data of the page; set only with `keepSnapshots`, as they are deleted otherwise
   */
  snapshotPaths?: {before: string; after: string};
};

/**
 * What happens between the start of a check and its second snapshot
 */
export type RetentionRun = {
  flow: () => Promise<void>;
  repetitions: number;
  snapshotPaths: NonNullable<RetentionCheckResult['snapshotPaths']>;
};
