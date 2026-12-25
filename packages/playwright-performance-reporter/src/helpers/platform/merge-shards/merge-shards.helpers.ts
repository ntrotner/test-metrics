import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import {
  type BudgetEvaluation,
  type ResultAccumulator,
  Logger,
  isResultAccumulator,
  testCaseParent,
} from '@test-metrics/core';
import {
  ComparisonPresenter,
  type MarkdownSummaryPresenter,
  type MergeProblem,
  type RunSummary,
  isObject,
  isRunRecord,
  isShardPosition,
  mergeRuns,
  nativePresenters,
  shardGroupFileOf,
} from '@test-metrics/presenters';
import {
  BudgetLedger,
} from '../../performance/budget-ledger';
import {
  resolveBudgetAnnotation,
} from '../budget-log';
import {
  MergeShardsError,
} from '../merge-shards-error';
import {
  closePresenters,
  notifyBudgetEvaluation,
} from '../presenter-calls';
import {
  comparisonReportFiles,
  defaultAggregateFile,
  defaultHistoryFolder,
  defaultSummaryFile,
  errorCodeOfProblem,
  fixOfProblem,
} from './merge-shards.consts';
import {
  type MergeShardsOptions,
  type MergeShardsResult,
  type ShardOutput,
} from './merge-shards.interfaces';

/**
 * Parsed content of a json file, undefined if it cannot be read or parsed
 *
 * @param filePath file to parse, skipped with a warning if it is no json
 */
async function readJson(filePath: string): Promise<unknown> {
  try {
    const content: unknown = JSON.parse(await fs.promises.readFile(filePath, 'utf8'));
    return content;
  } catch (error) {
    Logger.warning(`Skipping ${filePath}, it cannot be read as json: ${String(error)}`);
    return undefined;
  }
}

/**
 * Whether a directory lies inside another one or is the same
 *
 * @param inner directory that may lie inside
 * @param outer enclosing directory
 */
function isInside(inner: string, outer: string): boolean {
  const relative = path.relative(path.resolve(outer), path.resolve(inner));
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

/**
 * Refuse a history inside a shard directory, where the records of the shards and the merged record would count twice
 *
 * @param dirs shard directories
 * @param historyDir history of the merged run
 */
function assertSeparateHistory(dirs: string[], historyDir: string | undefined): void {
  const overlapping = historyDir === undefined ? [] : dirs.filter(dir => isInside(historyDir, dir));
  if (overlapping.length > 0) {
    const message = `The history ${historyDir} lies inside the shard directory ${overlapping.join(', ')}. Pass a history outside of the shard directories.`;
    throw new MergeShardsError('history-overlap', message, {dirs: overlapping});
  }
}

/**
 * Newest record measured with `--shard` in the history folder of a shard directory.
 * Records of other versions and unreadable files are skipped with a warning.
 *
 * @param dir shard directory
 * @param historyFolder folder of the run records inside it
 */
async function readShardRecord(dir: string, historyFolder: string): Promise<RunSummary> {
  const folder = path.join(dir, historyFolder);
  const entries = fs.existsSync(folder) ? await fs.promises.readdir(folder) : [];
  const filePaths = entries.filter(file => file.endsWith('.json')).toSorted().map(file => path.join(folder, file));
  const contents = await Promise.all(filePaths.map(async filePath => ({filePath, content: await readJson(filePath)})));
  const records: RunSummary[] = [];
  let hasInvalidShard = false;
  for (const {filePath, content} of contents) {
    if (isRunRecord(content)) {
      const {version, ...record} = content;
      records.push(record);
    } else if (isObject(content) && content['shard'] !== undefined && !isShardPosition(content['shard'])) {
      hasInvalidShard = true;
    } else if (content !== undefined) {
      Logger.warning(`Skipping ${filePath}, it is not a run record of this version`);
    }
  }

  const newest = records.filter(record => record.shard !== undefined).toSorted((a, b) => b.startedAt - a.startedAt)[0];
  if (newest !== undefined) {
    return newest;
  }

  if (hasInvalidShard) {
    throw new MergeShardsError('invalid-shard', `The run record in ${folder} has an invalid shard. Pass the output of a run started with --shard=<current>/<total>.`, {dirs: [dir]});
  }

  if (records.length > 0) {
    throw new MergeShardsError('unsharded-record', `The run record in ${folder} was not measured with --shard. Pass only directories of sharded runs.`, {dirs: [dir]});
  }

  throw new MergeShardsError('no-input', `No run record in ${folder}. Pass the output directory of a shard, which contains its history folder.`, {dirs: [dir]});
}

/**
 * Aggregate of a shard directory
 *
 * @param dir shard directory
 * @param aggregateFile file name of the aggregate inside it
 */
async function readShardAggregate(dir: string, aggregateFile: string): Promise<ResultAccumulator> {
  const filePath = path.join(dir, aggregateFile);
  const content = fs.existsSync(filePath) ? await readJson(filePath) : undefined;
  if (!isResultAccumulator(content)) {
    throw new MergeShardsError('no-input', `No aggregate in ${filePath}. Configure the jsonAggregatePresenter of the shards to write ${aggregateFile}.`, {dirs: [dir]});
  }

  return content;
}

/**
 * Read the newest shard record and the aggregate of every shard directory
 *
 * @param options directories and file names of the shards
 */
async function readShards(options: MergeShardsOptions): Promise<ShardOutput[]> {
  if (options.dirs.length === 0) {
    throw new MergeShardsError('no-input', 'No shard directory given. Pass the output directory of every shard.');
  }

  return Promise.all(options.dirs.map(async dir => ({
    dir,
    record: await readShardRecord(dir, options.historyFolder ?? defaultHistoryFolder),
    aggregate: await readShardAggregate(dir, options.aggregateFile ?? defaultAggregateFile),
  })));
}

/**
 * Error of the first problem that prevents the merge
 *
 * @param problems problems of the pure merge
 * @param shards outputs of the shards
 */
function errorOf(problems: MergeProblem[], shards: ShardOutput[]): MergeShardsError {
  const [first] = problems;
  if (first === undefined) {
    return new MergeShardsError('no-input', 'No shard to merge. Pass the output directory of every shard.');
  }

  const dirs = shards.filter(shard => first.files.includes(shard.record.file)).map(shard => shard.dir);
  return new MergeShardsError(errorCodeOfProblem[first.kind], `${first.message} (${dirs.join(', ')}). ${fixOfProblem[first.kind]}.`, {
    dirs,
    shards: problems.flatMap(problem => problem.shard === undefined ? [] : [problem.shard]),
    problems: problems.map(problem => problem.message),
  });
}

/**
 * Merge the shard records into one run, or throw why they cannot be merged
 *
 * @param shards outputs of the shards
 * @param allowPartial whether missing shards are allowed
 */
function mergeShardRecords(shards: ShardOutput[], allowPartial: boolean): RunSummary {
  const records = shards.map(shard => shard.record).toSorted((a, b) => (a.shard?.current ?? 0) - (b.shard?.current ?? 0));
  const file = records[0] === undefined ? undefined : shardGroupFileOf(records[0]);
  const result = mergeRuns(records, {id: path.basename(file ?? '', '.json'), file: file ?? '', allowPartial});
  if ('problems' in result) {
    throw errorOf(result.problems, shards);
  }

  return result.run;
}

/**
 * Evaluate the budgets on the merged aggregates, relative rules against the history of the comparison
 *
 * @param budgets budget options of the merge, whose `annotate` decides on the GitHub Actions annotations, and their ledger
 * @param shards outputs of the shards
 * @param presenters comparison that resolves the baselines and summary that lists the violations
 */
async function evaluateBudgets(
  {budgets, ledger}: Pick<MergeShardsOptions, 'budgets'> & {ledger: BudgetLedger | undefined},
  shards: ShardOutput[],
  presenters: {comparison: ComparisonPresenter; summary: MarkdownSummaryPresenter},
): Promise<BudgetEvaluation | undefined> {
  if (ledger === undefined) {
    return undefined;
  }

  for (const {aggregate} of shards) {
    for (const [caseId, steps] of Object.entries(aggregate)) {
      ledger.nameTest(caseId, steps[testCaseParent]?.name ?? caseId);
    }

    ledger.noteRunCondition(aggregate);
    ledger.record([aggregate]);
  }

  const verdict = await ledger.evaluate([presenters.comparison], resolveBudgetAnnotation(budgets?.annotate, process.env));
  if (verdict !== undefined) {
    await notifyBudgetEvaluation([presenters.summary], verdict.evaluation);
  }

  return verdict?.evaluation;
}

/**
 * Write the merged aggregate, comparison and summary, and the merged record into the history
 *
 * @param run merged run
 * @param shards outputs of the shards
 * @param options directories and file names of the merge
 */
async function writeMerge(run: RunSummary, shards: ShardOutput[], options: MergeShardsOptions & {ledger: BudgetLedger | undefined}): Promise<Pick<MergeShardsResult, 'written' | 'budgets'>> {
  const outputDir = options.outDir ?? process.cwd();
  const historyDir = options.historyDir ?? fs.mkdtempSync(path.join(os.tmpdir(), 'merge-shards-history-'));
  const aggregateFile = options.aggregateFile ?? defaultAggregateFile;
  const summaryFile = options.summaryFile ?? defaultSummaryFile;
  try {
    const comparison = new ComparisonPresenter({historyDir, outputDir});
    comparison.adoptRun(run);
    const summary = new nativePresenters.markdownSummaryPresenter({
      outputDir, outputFile: summaryFile, comparison, githubStepSummary: options.githubStepSummary ?? true,
    });
    const aggregate = new nativePresenters.jsonAggregatePresenter({outputDir, outputFile: aggregateFile});
    await Promise.all(shards.flatMap(shard => [aggregate.write(shard.aggregate), summary.write(shard.aggregate)]));
    const budgets = await evaluateBudgets(options, shards, {comparison, summary});
    if (!await closePresenters([comparison, aggregate, summary])) {
      throw new Error(`Failed to write the merged reports into ${outputDir}`);
    }

    const written = [aggregateFile, ...comparisonReportFiles, summaryFile].map(file => path.join(outputDir, file));
    return {written: options.historyDir === undefined ? written : [...written, path.join(historyDir, run.file)], budgets};
  } finally {
    if (options.historyDir === undefined) {
      fs.rmSync(historyDir, {recursive: true, force: true});
    }
  }
}

/**
 * Merge the output of the shards of one CI run (`--shard=i/n`) into one aggregate, comparison, summary and history record.
 * Every shard directory holds the history folder and the aggregate of its run, of which the newest shard record is used.
 * Everything is validated before the first file is written, so a failed merge leaves no output.
 *
 * @param options shard directories, output and history directories and whether shards may be missing
 * @throws {MergeShardsError} if the shards cannot be merged, e.g. as one is missing or measured twice
 */
export async function mergeShards(options: MergeShardsOptions): Promise<MergeShardsResult> {
  assertSeparateHistory(options.dirs, options.historyDir);
  const ledger = options.budgets === undefined ? undefined : new BudgetLedger(options.budgets);
  const shards = await readShards(options);
  const run = mergeShardRecords(shards, options.allowPartial ?? false);
  const total = shards[0]?.record.shard?.total ?? 1;
  const present = [...new Set(shards.map(shard => shard.record.shard?.current ?? 1))].toSorted((a, b) => a - b);
  const missing = Array.from({length: total}, (_, index) => index + 1).filter(index => !present.includes(index));
  const {written, budgets} = await writeMerge(run, shards, {...options, ledger});
  return {
    total, present, missing, partial: run.partial === true, written, ...(budgets === undefined ? {} : {budgets}),
  };
}
