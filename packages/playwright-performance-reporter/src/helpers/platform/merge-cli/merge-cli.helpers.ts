import process from 'node:process';
import {
  parseArgs,
} from 'node:util';
import {
  Logger,
} from '@test-metrics/core';
import {
  type MergeShardsOptions,
  type MergeShardsResult,
  mergeShards,
} from '../merge-shards';
import {
  MergeShardsError,
} from '../merge-shards-error';
import {
  exitCodes,
  mergeFlags,
  mergeUsage,
} from './merge-cli.consts';
import {
  type MergeCommand,
} from './merge-cli.interfaces';

/**
 * Options of `mergeShards` from the parsed flags, leaving out the flags that were not given so the defaults of `mergeShards` apply
 *
 * @param dirs shard directories after `merge`
 * @param values parsed flags of `merge`
 */
function mergeOptionsOf(dirs: string[], values: ReturnType<typeof parseArgs<{options: typeof mergeFlags}>>['values']): MergeShardsOptions {
  return {
    dirs,
    allowPartial: values['allow-partial'] ?? false,
    ...(values.out === undefined ? {} : {outDir: values.out}),
    ...(values.history === undefined ? {} : {historyDir: values.history}),
    ...(values['history-folder'] === undefined ? {} : {historyFolder: values['history-folder']}),
    ...(values['aggregate-file'] === undefined ? {} : {aggregateFile: values['aggregate-file']}),
    ...(values['summary-file'] === undefined ? {} : {summaryFile: values['summary-file']}),
  };
}

/**
 * Reads the arguments of the command line, without the node binary and the script, into a merge, a request for the usage or a usage error.
 * It never throws: unknown flags, a missing flag value, an unknown command and a merge without directories are usage errors.
 *
 * @param argv arguments after the script, e.g. `['merge', 'shard-1', 'shard-2', '--json']`
 */
export function parseMergeArguments(argv: readonly string[]): MergeCommand {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...argv], options: mergeFlags, allowPositionals: true, strict: true,
    });
  } catch (error) {
    return {kind: 'usage-error', message: error instanceof Error ? error.message : String(error)};
  }

  const {values, positionals: [command, ...dirs]} = parsed;
  if (values.help === true) {
    return {kind: 'help'};
  }

  if (command !== 'merge') {
    return {kind: 'usage-error', message: command === undefined ? 'Missing command, expected merge' : `Unknown command ${command}, expected merge`};
  }

  if (dirs.length === 0) {
    return {kind: 'usage-error', message: 'merge needs the output directory of at least one shard'};
  }

  return {kind: 'merge', json: values.json ?? false, options: mergeOptionsOf(dirs, values)};
}

/**
 * Exit code of a failed merge: 1 if the shards cannot be merged, 2 for an unexpected error such as a file that cannot be written
 *
 * @param error what the merge threw
 */
export function exitCodeOf(error: unknown): number {
  return error instanceof MergeShardsError ? exitCodes.unmergeable : exitCodes.failure;
}

/**
 * One sentence on the merge for people, naming the merged and missing shards and the written files
 *
 * @param result outcome of the merge
 */
function describeMerge(result: MergeShardsResult): string {
  const missing = result.missing.length === 0 ? '' : `, missing ${result.missing.join(', ')} (partial)`;
  return `Merged shards ${result.present.join(', ')} of ${result.total}${missing} into:\n${result.written.map(file => `  ${file}\n`).join('')}`;
}

/**
 * The error of a failed merge as JSON, with the code and details of a `MergeShardsError`
 *
 * @param error what the merge threw
 */
function errorJson(error: unknown): string {
  const description = error instanceof MergeShardsError
    ? {
      name: error.name, code: error.code, message: error.message, details: error.details,
    }
    : {name: error instanceof Error ? error.name : 'Error', message: String(error)};
  return `${JSON.stringify({error: description}, null, 2)}\n`;
}

/**
 * Runs a merge and prints its result to stdout, or its error to stderr, both as JSON with `--json` on stdout
 *
 * @param command parsed merge
 */
async function runMerge(command: Extract<MergeCommand, {kind: 'merge'}>): Promise<number> {
  Logger.writeToStandardError();
  try {
    const result = await mergeShards(command.options);
    process.stdout.write(command.json ? `${JSON.stringify(result, null, 2)}\n` : describeMerge(result));
    return exitCodes.merged;
  } catch (error) {
    if (command.json) {
      process.stdout.write(errorJson(error));
    } else {
      process.stderr.write(error instanceof MergeShardsError ? `${error.code}: ${error.message}\n` : `Merge failed: ${String(error)}\n`);
    }

    return exitCodeOf(error);
  }
}

/**
 * The command line `playwright-performance-reporter merge <dir...>`: parses the arguments, merges and prints the outcome.
 * It returns the exit code instead of exiting, 0 merged, 1 the shards cannot be merged, 2 wrong usage or an unexpected error.
 * Logs go to stderr, so stdout holds only the result.
 *
 * @param argv arguments after the script
 */
export async function runMergeCli(argv: readonly string[]): Promise<number> {
  const command = parseMergeArguments(argv);
  switch (command.kind) {
    case 'help': {
      process.stdout.write(mergeUsage);
      return exitCodes.merged;
    }

    case 'usage-error': {
      process.stderr.write(`${command.message}\n\n${mergeUsage}`);
      return exitCodes.failure;
    }

    case 'merge': {
      return runMerge(command);
    }
  }
}
