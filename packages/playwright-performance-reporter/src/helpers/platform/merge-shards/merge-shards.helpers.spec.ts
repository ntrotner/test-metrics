/* eslint-disable @typescript-eslint/naming-convention -- the test data uses the CDP metric names */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import {
  Logger,
  testCaseParent,
  type ResultAccumulator,
} from '@test-metrics/core';
import {
  type RunSummary,
  type ShardPosition,
  mergeRuns,
} from '@test-metrics/presenters';
import {
  MergeShardsError,
} from '../merge-shards-error';
import {
  mergeShards,
} from '.';

let root: string;

/**
 * Compact record of one shard of a CI run, whose only test is named after the shard
 */
function shardRecord(shard: ShardPosition, fields: Partial<RunSummary> = {}): RunSummary {
  const key = `test-${shard.current}`;
  return {
    id: `performance-run-${shard.current}`,
    file: `performance-run-${shard.current}.json`,
    startedAt: 1000 + shard.current,
    conditions: 'unthrottled',
    metadata: {ciRunId: '42'},
    shard,
    entities: {
      [key]: {
        key,
        kind: 'test',
        testId: key,
        testName: key,
        order: 0,
        duration: 10,
        metrics: {
          entityDuration: {
            kind: 'cumulative', value: 10, lower: 10, upper: 10, median: 10, observations: 1,
          },
        },
      },
    },
    ...fields,
  };
}

/**
 * Aggregate of a shard with its only test
 */
function shardAggregate(current: number): ResultAccumulator {
  return {
    [`test-${current}`]: {
      [testCaseParent]: {
        name: `test-${current}`,
        startMeasurement: 0,
        endMeasurement: 10,
        startMetrics: [],
        stopMetrics: [{id: 'page', metric: {JSHeapUsedSize: 100 * current}}],
        samplingMetrics: [],
      },
    },
  };
}

/**
 * Aggregate of a shard with one repeat of a test all shards run, and its step `Open`
 *
 * @param current shard, which gives the repeat its own id
 * @param stepMetrics metrics the step measured in this shard
 */
function repeatAggregate(current: number, stepMetrics: Record<string, number>): ResultAccumulator {
  const measured = {
    startMeasurement: 0, endMeasurement: 10, endMeasurementOffset: 0, startMetrics: [], samplingMetrics: [],
  };
  return {
    [`checkout-repeat-${current}`]: {
      [testCaseParent]: {...measured, name: 'checkout', stopMetrics: []},
      open: {...measured, name: 'Open', stopMetrics: [{id: 'page', metric: stepMetrics}]},
    },
  };
}

/**
 * Write the output of one shard into its own directory, as a CI job uploads it
 */
function writeShard(name: string, records: Array<Record<string, unknown>>, aggregate: ResultAccumulator | undefined): string {
  const dir = path.join(root, name);
  fs.mkdirSync(path.join(dir, 'performance-history'), {recursive: true});
  for (const record of records) {
    fs.writeFileSync(path.join(dir, 'performance-history', String(record['file'])), JSON.stringify(record));
  }

  if (aggregate !== undefined) {
    fs.writeFileSync(path.join(dir, 'performance-aggregate.json'), JSON.stringify(aggregate));
  }

  return dir;
}

/**
 * Shard directory with one valid record and its aggregate
 */
function validShard(shard: ShardPosition, fields: Partial<RunSummary> = {}): string {
  return writeShard(`shard-${shard.current}-${shard.total}-${String(fields.metadata?.['ciRunId'] ?? '42')}`, [{version: 2, ...shardRecord(shard, fields)}], shardAggregate(shard.current));
}

/**
 * Files below a directory, relative to it, sorted
 */
function filesBelow(dir: string): string[] {
  return fs.existsSync(dir) ? fs.readdirSync(dir, {recursive: true, encoding: 'utf8'}).toSorted() : [];
}

/**
 * Parsed json file
 */
function readJson(filePath: string): unknown {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

/**
 * Error code and the files below the output and history directories of a merge that must fail
 */
async function failureOf(dirs: string[], historyDir = path.join(root, 'history')): Promise<{code: string; written: string[]}> {
  const outDir = path.join(root, 'out');
  let code = 'merged';
  try {
    await mergeShards({
      dirs, outDir, historyDir, githubStepSummary: false,
    });
  } catch (error) {
    code = error instanceof MergeShardsError ? error.code : String(error);
  }

  return {code, written: [...filesBelow(outDir), ...filesBelow(historyDir)]};
}

describe('mergeShards', () => {
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'merge-shards-'));
    vi.spyOn(Logger, 'info').mockImplementation(() => {});
    vi.spyOn(Logger, 'warning').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    fs.rmSync(root, {recursive: true, force: true});
  });

  it('should write the merged record equal to the pure merge of the shard records', async () => {
    const dirs = [validShard({current: 2, total: 2}), validShard({current: 1, total: 2})];
    const historyDir = path.join(root, 'history');
    const settings = {id: 'performance-run-42-a1d0c6e8-shards-2', file: 'performance-run-42-a1d0c6e8-shards-2.json', allowPartial: false};
    const merged = {
      id: settings.id,
      file: settings.file,
      startedAt: 1001,
      conditions: 'unthrottled',
      metadata: {ciRunId: '42'},
      entities: {...shardRecord({current: 1, total: 2}).entities, ...shardRecord({current: 2, total: 2}).entities},
    };

    const result = await mergeShards({
      dirs, outDir: path.join(root, 'out'), historyDir, githubStepSummary: false,
    });

    expect({
      pure: mergeRuns([shardRecord({current: 2, total: 2}), shardRecord({current: 1, total: 2})], settings),
      result,
      record: readJson(path.join(historyDir, 'performance-run-42-a1d0c6e8-shards-2.json')),
    }).toStrictEqual({
      pure: {run: merged},
      result: {
        total: 2,
        present: [1, 2],
        missing: [],
        partial: false,
        written: [
          path.join(root, 'out', 'performance-aggregate.json'),
          path.join(root, 'out', 'performance-comparison.json'),
          path.join(root, 'out', 'performance-comparison.html'),
          path.join(root, 'out', 'performance-summary.md'),
          path.join(historyDir, 'performance-run-42-a1d0c6e8-shards-2.json'),
        ],
      },
      record: {version: 2, ...merged},
    });
  });

  it('should skip a record of another version and a corrupt file with a warning and merge the valid record', async () => {
    const dir = writeShard('with-skipped', [
      {version: 1, ...shardRecord({current: 1, total: 2}), file: 'performance-run-old.json'},
      {version: 2, ...shardRecord({current: 1, total: 2})},
    ], shardAggregate(1));
    fs.writeFileSync(path.join(dir, 'performance-history', 'performance-run-corrupt.json'), '{not json');

    const result = await mergeShards({dirs: [dir, validShard({current: 2, total: 2})], outDir: path.join(root, 'out'), githubStepSummary: false});

    expect({
      present: result.present,
      warnings: vi.mocked(Logger.warning).mock.calls.map(([message]) => message.split(', it ')[0]),
    }).toStrictEqual({
      present: [1, 2],
      warnings: [
        `Skipping ${path.join(dir, 'performance-history', 'performance-run-corrupt.json')}`,
        `Skipping ${path.join(dir, 'performance-history', 'performance-run-old.json')}`,
      ],
    });
  });

  it('should merge the newest sharded record of a shard directory', async () => {
    const dir = writeShard('with-older-run', [
      {version: 2, ...shardRecord({current: 1, total: 2}, {file: 'performance-run-older.json', startedAt: 1, metadata: {ciRunId: '41'}})},
      {version: 2, ...shardRecord({current: 1, total: 2})},
    ], shardAggregate(1));
    const historyDir = path.join(root, 'history');

    const result = await mergeShards({
      dirs: [dir, validShard({current: 2, total: 2})], outDir: path.join(root, 'out'), historyDir, githubStepSummary: false,
    });

    expect({present: result.present, history: filesBelow(historyDir)}).toStrictEqual({
      present: [1, 2],
      history: ['performance-run-42-a1d0c6e8-shards-2.json'],
    });
  });

  it('should refuse a merge without shard directories', async () => {
    await expect(failureOf([])).resolves.toStrictEqual({code: 'no-input', written: []});
  });

  it('should refuse a shard directory without run records', async () => {
    await expect(failureOf([writeShard('empty', [], shardAggregate(1))])).resolves.toStrictEqual({code: 'no-input', written: []});
  });

  it('should refuse a shard directory without an aggregate', async () => {
    const dir = writeShard('without-aggregate', [{version: 2, ...shardRecord({current: 1, total: 1})}], undefined);

    await expect(failureOf([dir])).resolves.toStrictEqual({code: 'no-input', written: []});
  });

  it('should refuse a run that was not measured with --shard', async () => {
    const dir = writeShard('unsharded', [{version: 2, ...shardRecord({current: 1, total: 1}, {shard: undefined})}], shardAggregate(1));

    await expect(failureOf([dir])).resolves.toStrictEqual({code: 'unsharded-record', written: []});
  });

  it('should refuse shards that disagree on the amount of shards', async () => {
    await expect(failureOf([validShard({current: 1, total: 2}), validShard({current: 2, total: 3})])).resolves.toStrictEqual({code: 'total-mismatch', written: []});
  });

  it('should refuse shards of different CI runs', async () => {
    const dirs = [validShard({current: 1, total: 2}), validShard({current: 2, total: 2}, {metadata: {ciRunId: '43'}})];

    await expect(failureOf(dirs)).resolves.toStrictEqual({code: 'run-mismatch', written: []});
  });

  it('should refuse shards without a CI run', async () => {
    const dirs = [validShard({current: 1, total: 2}, {metadata: {}}), validShard({current: 2, total: 2}, {metadata: {}})];

    await expect(failureOf(dirs)).resolves.toStrictEqual({code: 'run-mismatch', written: []});
  });

  it('should refuse a missing shard and write nothing', async () => {
    await expect(failureOf([validShard({current: 1, total: 2})])).resolves.toStrictEqual({code: 'missing-shard', written: []});
  });

  it('should refuse a shard measured twice', async () => {
    const dirs = [
      validShard({current: 1, total: 2}),
      writeShard('rerun', [{version: 2, ...shardRecord({current: 1, total: 2})}], shardAggregate(1)),
      validShard({current: 2, total: 2}),
    ];

    await expect(failureOf(dirs)).resolves.toStrictEqual({code: 'duplicate-shard', written: []});
  });

  it('should refuse a record with an invalid shard', async () => {
    const dir = writeShard('invalid', [{version: 2, ...shardRecord({current: 1, total: 2}), shard: {current: 0, total: 2}}], shardAggregate(1));

    await expect(failureOf([dir])).resolves.toStrictEqual({code: 'invalid-shard', written: []});
  });

  it('should refuse shards measured under different conditions', async () => {
    const dirs = [validShard({current: 1, total: 2}), validShard({current: 2, total: 2}, {conditions: 'cpu 4x'})];

    await expect(failureOf(dirs)).resolves.toStrictEqual({code: 'conditions-mismatch', written: []});
  });

  it('should refuse a history inside a shard directory', async () => {
    const dirs = [validShard({current: 1, total: 2}), validShard({current: 2, total: 2})];

    await expect(failureOf(dirs, path.join(dirs[0]!, 'merged-history'))).resolves.toStrictEqual({code: 'history-overlap', written: []});
  });

  it('should name the directory and the fix of a missing shard in the error', async () => {
    const dir = validShard({current: 1, total: 2});

    await expect(mergeShards({dirs: [dir], githubStepSummary: false})).rejects.toThrow(`Shard 2/2 of ciRunId 42 is missing (${dir}). Pass the directory of every shard, or allow a partial merge.`);
  });

  it('should write a partial run flagged as partial when missing shards are allowed', async () => {
    const historyDir = path.join(root, 'history');

    const result = await mergeShards({
      dirs: [validShard({current: 1, total: 2})], outDir: path.join(root, 'out'), historyDir, allowPartial: true, githubStepSummary: false,
    });

    expect({
      result: {missing: result.missing, partial: result.partial},
      record: readJson(path.join(historyDir, 'performance-run-42-a1d0c6e8-shards-2.json')),
    }).toMatchObject({
      result: {missing: [2], partial: true},
      record: {version: 2, partial: true},
    });
  });

  it('should overwrite the merged record and reports when the same run is merged again', async () => {
    const dirs = [validShard({current: 1, total: 2}), validShard({current: 2, total: 2})];
    const options = {
      dirs, outDir: path.join(root, 'out'), historyDir: path.join(root, 'history'), githubStepSummary: false,
    };

    await mergeShards(options);
    await mergeShards(options);

    expect({out: filesBelow(options.outDir), history: filesBelow(options.historyDir)}).toStrictEqual({
      out: ['performance-aggregate.json', 'performance-comparison.html', 'performance-comparison.json', 'performance-summary.md'],
      history: ['performance-run-42-a1d0c6e8-shards-2.json'],
    });
  });

  it('should write the union of the shard aggregates', async () => {
    const outDir = path.join(root, 'out');

    await mergeShards({dirs: [validShard({current: 1, total: 2}), validShard({current: 2, total: 2})], outDir, githubStepSummary: false});

    expect(readJson(path.join(outDir, 'performance-aggregate.json'))).toStrictEqual({...shardAggregate(1), ...shardAggregate(2)});
  });

  it('should evaluate the budgets on the merged run, relative rules against the history', async () => {
    const result = await mergeShards({
      dirs: [validShard({current: 1, total: 2}), validShard({current: 2, total: 2})],
      outDir: path.join(root, 'out'),
      historyDir: path.join(root, 'history'),
      githubStepSummary: false,
      budgets: {rules: [{metric: 'JSHeapUsedSize', max: 150}, {metric: 'JSHeapUsedSize', relative: {max: 0.5}}], onViolation: 'warn'},
    });

    expect({
      violations: result.budgets?.violations.map(violation => [violation.name, violation.actual]),
      skipped: result.budgets?.skipped.length,
    }).toStrictEqual({violations: [['test-2', 200]], skipped: 2});
  });

  it.each([
    ['by default', {}, ['::warning title=Budget violation', '::notice title=Budget skipped', '::notice title=Budget skipped']],
    ['not with annotate false', {annotate: false}, []],
  ] as const)('should annotate the budgets of the merged run on GitHub Actions %s', async (_title, annotation, expected) => {
    vi.stubEnv('GITHUB_ACTIONS', 'true');
    const raw = vi.spyOn(Logger, 'raw').mockImplementation(() => {});
    await mergeShards({
      dirs: [validShard({current: 1, total: 2}), validShard({current: 2, total: 2})],
      outDir: path.join(root, 'out'),
      historyDir: path.join(root, 'history'),
      githubStepSummary: false,
      budgets: {rules: [{metric: 'JSHeapUsedSize', max: 150}, {metric: 'JSHeapUsedSize', relative: {max: 0.5}}], onViolation: 'warn', ...annotation},
    });

    expect(raw.mock.calls.map(([line]) => line.split('::', 2).join('::'))).toStrictEqual(expected);
  });

  it('should report a rule no shard measured without failing the merge, although onUnchecked is fail', async () => {
    vi.stubEnv('GITHUB_ACTIONS', 'true');
    const raw = vi.spyOn(Logger, 'raw').mockImplementation(() => {});
    const error = vi.spyOn(Logger, 'error').mockImplementation(() => {});
    const outDir = path.join(root, 'out');

    const result = await mergeShards({
      dirs: [validShard({current: 1, total: 2}), validShard({current: 2, total: 2})],
      outDir,
      githubStepSummary: false,
      budgets: {rules: [{metric: 'JSHeapUsedSiez', max: 150}], onUnchecked: 'fail'},
    });

    const message = 'Budget rule unchecked: metric "JSHeapUsedSiez" of tests matching "*": the matching tests and steps never measured it';
    expect({
      budgets: result.budgets,
      errors: error.mock.calls,
      annotations: raw.mock.calls,
      summary: fs.readFileSync(path.join(outDir, 'performance-summary.md'), 'utf8').split('### Unchecked budget rules')[1],
    }).toStrictEqual({
      budgets: {
        violations: [],
        skipped: [],
        unchecked: [{
          kind: 'unchecked', reason: 'never-measured', metric: 'JSHeapUsedSiez', namePattern: '*', aggregate: undefined,
        }],
      },
      errors: [[message]],
      annotations: [[`::error title=Budget not checked::${message}`]],
      summary: '\n\n- unchecked: metric &quot;JSHeapUsedSiez&quot; of tests matching &quot;*&quot;: the matching tests and steps never measured it\n',
    });
  });

  it('should report a rule as partly unchecked when only the step of the second shard misses the metric', async () => {
    const dirs = [
      writeShard('shard-1', [{version: 2, ...shardRecord({current: 1, total: 2})}], repeatAggregate(1, {JSHeapUsedSize: 100})),
      writeShard('shard-2', [{version: 2, ...shardRecord({current: 2, total: 2})}], repeatAggregate(2, {})),
    ];

    const result = await mergeShards({
      dirs, outDir: path.join(root, 'out'), githubStepSummary: false, budgets: {rules: [{metric: 'JSHeapUsedSize', max: 150}], onUnchecked: 'fail'},
    });

    expect(result.budgets?.unchecked).toStrictEqual([{
      kind: 'partly-unchecked',
      metric: 'JSHeapUsedSize',
      namePattern: '*',
      aggregate: undefined,
      executions: 2,
      uncheckedExecutions: 1,
      identities: [{name: 'Open', testName: 'checkout'}],
    }]);
  });

  it('should count a rule that only a test of the second shard matches as checked', async () => {
    const result = await mergeShards({
      dirs: [validShard({current: 1, total: 2}), validShard({current: 2, total: 2})],
      outDir: path.join(root, 'out'),
      githubStepSummary: false,
      budgets: {rules: [{metric: 'JSHeapUsedSize', namePattern: 'test-2', max: 250}], onUnchecked: 'fail'},
    });

    expect(result.budgets).toStrictEqual({violations: [], skipped: [], unchecked: []});
  });
});
