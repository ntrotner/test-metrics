import {
  defaultAggregateFile,
  defaultHistoryFolder,
  defaultSummaryFile,
} from '../merge-shards';

/**
 * Exit codes of the command line: merged, the shards cannot be merged (`MergeShardsError`), wrong usage or an unexpected error
 */
export const exitCodes = {
  merged: 0,
  unmergeable: 1,
  failure: 2,
} as const;

/**
 * Flags of `merge`, in the shape of `parseArgs` of `node:util`
 */
export const mergeFlags = {
  'allow-partial': {type: 'boolean'},
  out: {type: 'string'},
  history: {type: 'string'},
  'history-folder': {type: 'string'},
  'aggregate-file': {type: 'string'},
  'summary-file': {type: 'string'},
  json: {type: 'boolean'},
  help: {type: 'boolean', short: 'h'},
} as const;

/**
 * Usage of the command line, printed by `--help` and after a usage error
 */
export const mergeUsage = `Usage: playwright-performance-reporter merge <dir...> [options]

Merges the outputs of the shards of one sharded Playwright run (--shard=i/n) into one aggregate,
comparison and Markdown summary. Each <dir> is the output directory of one shard, holding its
history folder and its aggregate file.

Options:
  --allow-partial            Merge although shards are missing; the merged run is marked partial
                             and never becomes a baseline
  --out <dir>                Directory of the merged reports (default: the working directory)
  --history <dir>            History the merged run is compared against and written into; it must
                             not lie inside a shard directory (default: no baseline, no record)
  --history-folder <name>    History folder inside each shard directory (default: ${defaultHistoryFolder})
  --aggregate-file <name>    Aggregate file inside each shard directory and of the merge
                             (default: ${defaultAggregateFile})
  --summary-file <name>      File name of the merged Markdown summary (default: ${defaultSummaryFile})
  --json                     Print the result, or the error, as JSON on stdout
  -h, --help                 Print this usage

Exit codes: 0 merged, 1 the shards cannot be merged, 2 wrong usage or an unexpected error.

Examples:
  playwright-performance-reporter merge shard-1 shard-2
  playwright-performance-reporter merge shards/* --history performance-history --out merged
  playwright-performance-reporter merge shard-1 shard-3 --allow-partial --json
`;
