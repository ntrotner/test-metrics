import {
  type MergeProblem,
} from '@test-metrics/presenters';
import {
  type MergeShardsErrorCode,
} from '../merge-shards-error';

/**
 * Folder of the run records inside a shard directory
 */
export const defaultHistoryFolder = 'performance-history';

/**
 * File name of the aggregate inside a shard directory and of the merged aggregate
 */
export const defaultAggregateFile = 'performance-aggregate.json';

/**
 * File name of the merged Markdown summary
 */
export const defaultSummaryFile = 'performance-summary.md';

/**
 * File names of the comparison presenter's reports, which the merge keeps
 */
export const comparisonReportFiles = ['performance-comparison.json', 'performance-comparison.html'] as const;

/**
 * Error code of each problem of the pure merge
 */
export const errorCodeOfProblem: Readonly<Record<MergeProblem['kind'], MergeShardsErrorCode>> = {
  missing: 'missing-shard',
  duplicate: 'duplicate-shard',
  'total-mismatch': 'total-mismatch',
  'not-sharded': 'unsharded-record',
  'key-collision': 'run-mismatch',
  'conditions-mismatch': 'conditions-mismatch',
  'ciRunId-mismatch': 'run-mismatch',
};

/**
 * How to fix the shards of each error code of the pure merge
 */
export const fixOfProblem: Readonly<Record<MergeProblem['kind'], string>> = {
  missing: 'Pass the directory of every shard, or allow a partial merge',
  duplicate: 'Pass each shard once; a rerun of one shard repeats its index, keep only the latest output',
  'total-mismatch': 'Pass the shards of one run with the same --shard total',
  'not-sharded': 'Pass only directories of runs started with --shard',
  'key-collision': 'Pass the shards of one run; a test measured by two shards comes from a different split',
  'conditions-mismatch': 'Measure every shard under the same throttling',
  'ciRunId-mismatch': 'Pass the shards of one CI run, and set metadata.ciRunId outside GitHub Actions and GitLab',
};
