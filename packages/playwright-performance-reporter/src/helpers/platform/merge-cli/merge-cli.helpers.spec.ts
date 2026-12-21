import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type MockInstance,
  vi,
} from 'vitest';
import {
  Logger,
} from '@test-metrics/core';
import {
  MergeShardsError,
} from '../merge-shards-error';
import {
  exitCodeOf,
  parseMergeArguments,
  runMergeCli,
} from '.';

let root: string;
let stdout: MockInstance;
let stderr: MockInstance;

/**
 * A write that succeeds at once, calling the callback `print` waits for
 */
function acceptWrite(_text: unknown, _encoding: unknown, callback?: (error?: Error) => void): boolean {
  callback?.();
  return true;
}

/**
 * A write that fails like stdout on a closed pipe
 */
function failWrite(_text: unknown, _encoding: unknown, callback?: (error?: Error) => void): boolean {
  callback?.(new Error('write EPIPE'));
  return false;
}

/**
 * Everything the command line wrote to a stream, joined
 */
function written(stream: MockInstance): string {
  return stream.mock.calls.map(call => String(call[0])).join('');
}

describe('merge command line', () => {
  beforeEach(async () => {
    root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'merge-cli-'));
    stdout = vi.spyOn(process.stdout, 'write').mockImplementation(acceptWrite);
    stderr = vi.spyOn(process.stderr, 'write').mockImplementation(acceptWrite);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await fs.promises.rm(root, {recursive: true, force: true});
  });

  it('should read the shard directories of merge with the defaults of mergeShards', () => {
    expect(parseMergeArguments(['merge', 'shard-1', 'shard-2'])).toStrictEqual({
      kind: 'merge',
      json: false,
      options: {dirs: ['shard-1', 'shard-2'], allowPartial: false},
    });
  });

  it('should map every flag onto the options of mergeShards', () => {
    expect(parseMergeArguments([
      'merge',
      'a',
      '--allow-partial',
      '--out',
      'merged',
      '--history',
      'history',
      'b',
      '--json',
      '--history-folder',
      'performance-history-shard',
      '--aggregate-file',
      'shard-aggregate.json',
      '--summary-file',
      'shard-summary.md',
    ])).toStrictEqual({
      kind: 'merge',
      json: true,
      options: {
        dirs: ['a', 'b'],
        allowPartial: true,
        outDir: 'merged',
        historyDir: 'history',
        historyFolder: 'performance-history-shard',
        aggregateFile: 'shard-aggregate.json',
        summaryFile: 'shard-summary.md',
      },
    });
  });

  it.each([
    [['--help']],
    [['-h']],
    [['merge', 'a', '--help']],
    [['unknown', '--help']],
  ])('should ask for the usage with %j', argv => {
    expect(parseMergeArguments(argv)).toStrictEqual({kind: 'help'});
  });

  it.each([
    [[], 'Missing command, expected merge'],
    [['split', 'a'], 'Unknown command split, expected merge'],
    [['merge'], 'merge needs the output directory of at least one shard'],
    [['merge', '--json'], 'merge needs the output directory of at least one shard'],
  ])('should reject %j as %s', (argv, message) => {
    expect(parseMergeArguments(argv)).toStrictEqual({kind: 'usage-error', message});
  });

  it('should reject an unknown flag with its name', () => {
    const command = parseMergeArguments(['merge', 'a', '--partial']);

    expect(command).toMatchObject({kind: 'usage-error'});
    expect(JSON.stringify(command)).toMatch(/--partial/);
  });

  it('should reject a flag without its value', () => {
    const command = parseMergeArguments(['merge', 'a', '--out']);

    expect(command).toMatchObject({kind: 'usage-error'});
    expect(JSON.stringify(command)).toMatch(/--out/);
  });

  it('should exit with 2 and print the usage on stderr without arguments', async () => {
    const code = await runMergeCli([]);

    expect({code, stdout: written(stdout)}).toStrictEqual({code: 2, stdout: ''});
    expect(written(stderr)).toMatch(/^Missing command, expected merge\n\nUsage: playwright-performance-reporter merge <dir\.\.\.>/);
  });

  it('should exit with 0 and print the usage with examples on stdout for --help', async () => {
    const code = await runMergeCli(['--help']);

    expect({code, stderr: written(stderr)}).toStrictEqual({code: 0, stderr: ''});
    expect(written(stdout)).toMatch(/Examples:\n {2}playwright-performance-reporter merge shard-1 shard-2\n/);
  });

  it('should exit with 1 and name the problem on stderr if the shards cannot be merged', async () => {
    const code = await runMergeCli(['merge', root]);

    expect({code, stdout: written(stdout)}).toStrictEqual({code: 1, stdout: ''});
    expect(written(stderr)).toMatch(/^no-input: .*merge-cli-/);
  });

  it('should print the error of an unmergeable merge as json on stdout with --json', async () => {
    const code = await runMergeCli(['merge', root, '--json']);
    const output: unknown = JSON.parse(written(stdout));

    expect(code).toBe(1);
    expect(output).toMatchObject({error: {name: 'MergeShardsError', code: 'no-input'}});
  });

  it('should print a usage error as json on stdout with --json and still exit with 2', async () => {
    const code = await runMergeCli(['merge', '--json']);
    const output: unknown = JSON.parse(written(stdout));

    expect({code, stderr: written(stderr)}).toStrictEqual({code: 2, stderr: ''});
    expect(output).toStrictEqual({error: {name: 'UsageError', message: 'merge needs the output directory of at least one shard'}});
  });

  it('should print an unparsable flag as a json usage error with --json', async () => {
    const code = await runMergeCli(['merge', 'a', '--json', '--partial']);
    const output: unknown = JSON.parse(written(stdout));

    expect(code).toBe(2);
    expect(output).toMatchObject({error: {name: 'UsageError'}});
    expect(JSON.stringify(output)).toMatch(/--partial/);
  });

  it('should log and exit with 2 instead of rejecting if stdout cannot be written', async () => {
    const error = vi.spyOn(Logger, 'error').mockImplementation(() => undefined);
    stdout.mockImplementation(failWrite);

    const code = await runMergeCli(['merge', root, '--json']);

    expect({code, calls: error.mock.calls}).toStrictEqual({code: 2, calls: [['Merge failed unexpectedly', 'Error: write EPIPE']]});
  });

  it('should exit with 1 only for an error of the merge and with 2 for anything else', () => {
    expect([exitCodeOf(new MergeShardsError('missing-shard', 'Shard 2 is missing')), exitCodeOf(new Error('EACCES')), exitCodeOf('thrown')])
      .toStrictEqual([1, 2, 2]);
  });
});
