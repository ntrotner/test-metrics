import {
  type BudgetEvaluation,
  type BudgetOptions,
  type ResultAccumulator,
} from '@test-metrics/core';
import {
  type RunSummary,
} from '@test-metrics/presenters';

/**
 * Where the shards are read from and the merged reports are written to
 */
export type MergeShardsOptions = {
  /**
   * Output directory of each shard, with the history folder and the aggregate file of its run
   */
  dirs: string[];

  /**
   * Merge although shards are missing. The merged run is marked partial and never becomes a baseline. Defaults to false.
   */
  allowPartial?: boolean | undefined;

  /**
   * Directory of the merged aggregate, comparison and summary. Defaults to the working directory.
   */
  outDir?: string | undefined;

  /**
   * History the merged run is compared against and written into. Without it, the merged run has no baseline and no record is written.
   * It must not lie inside a shard directory, where the shard records would count twice.
   */
  historyDir?: string | undefined;

  /**
   * Folder of the run records inside each shard directory, the `historyDir` of the shards. Defaults to `performance-history`.
   */
  historyFolder?: string | undefined;

  /**
   * File name of the aggregate inside each shard directory and of the merged aggregate. Defaults to `performance-aggregate.json`.
   */
  aggregateFile?: string | undefined;

  /**
   * File name of the merged Markdown summary. Defaults to `performance-summary.md`.
   */
  summaryFile?: string | undefined;

  /**
   * Append the summary to the GitHub Actions job summary when `$GITHUB_STEP_SUMMARY` is set. Defaults to true.
   */
  githubStepSummary?: boolean | undefined;

  /**
   * Budgets evaluated on the merged run, relative rules against `historyDir`
   */
  budgets?: BudgetOptions | undefined;
};

/**
 * Outcome of a merge
 */
export type MergeShardsResult = {
  /**
   * Amount of shards of the run
   */
  total: number;

  /**
   * One-based indexes of the merged shards
   */
  present: number[];

  /**
   * One-based indexes of the shards that were missing, only with `allowPartial`
   */
  missing: number[];
  partial: boolean;

  /**
   * Paths of the written files
   */
  written: string[];

  /**
   * Violated, skipped and unchecked budget rules of the merged run, if budgets were given. The merge itself never fails on them,
   * whatever `onViolation` and `onUnchecked` say, so the caller decides.
   */
  budgets?: BudgetEvaluation | undefined;
};

/**
 * Newest shard record of a shard directory and the aggregate next to it
 */
export type ShardOutput = {
  dir: string;
  record: RunSummary;
  aggregate: ResultAccumulator;
};
