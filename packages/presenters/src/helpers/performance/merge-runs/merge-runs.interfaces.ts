import {
  type ExcludedRun,
  type RunSummary,
} from '../../../comparison/comparison.interfaces';

/**
 * Reason shards cannot be merged into one run. Only `missing` can be overridden with `allowPartial`.
 */
type MergeProblemKind = 'missing' | 'duplicate' | 'total-mismatch' | 'not-sharded' | 'key-collision' | 'conditions-mismatch' | 'ciRunId-mismatch';

/**
 * Problem of a set of shards, with the files it concerns
 */
export type MergeProblem = {
  kind: MergeProblemKind;
  message: string;

  /**
   * Files of the shards the problem concerns, all shards if it concerns the set as a whole
   */
  files: string[];

  /**
   * One-based index of the shard that is missing or more than once in the set
   */
  shard?: number | undefined;
};

/**
 * Identity of the merged run and whether a merge without every shard is allowed
 */
export type MergeRunsSettings = {
  id: string;
  file: string;

  /**
   * Merge although shards are missing, the result is marked `partial`
   */
  allowPartial: boolean;
};

/**
 * Merged run, or the problems that prevent the merge
 */
export type MergeRunsResult = {run: RunSummary} | {problems: MergeProblem[]};

/**
 * Shard records of one CI run, ordered by their index, with what the first of them says about the set
 */
export type ShardSet = {
  shards: RunSummary[];

  /**
   * Sharded record with the lowest index, whose metadata the merged run takes
   */
  lowest: RunSummary;
  ciRunId: string;
  total: number;
  files: string[];
};

/**
 * Shard records of a history with the same CI run and amount of shards
 */
export type ShardGroup = {
  ciRunId: string;
  total: number;
  shards: RunSummary[];
};

/**
 * Runs of a history with the complete shard groups merged into one run each
 */
export type ShardGroups = {
  /**
   * Runs without a shard and the merged shard groups, oldest first
   */
  runs: RunSummary[];

  /**
   * Shard records that could not be merged, one per file
   */
  excluded: ExcludedRun[];

  /**
   * Files of the shard records per merged run file
   */
  members: ReadonlyMap<string, string[]>;
};
