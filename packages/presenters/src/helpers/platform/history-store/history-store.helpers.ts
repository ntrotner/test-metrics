import {
  execFile,
} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import {
  promisify,
} from 'node:util';
import {
  defaultHistoryPath,
  defaultHistoryRemote,
  gitMaxBufferBytes,
  gitPromptlessEnvironment,
  gitTimeoutMilliseconds,
  historyBranchPattern,
  historyCommitIdentity,
  historyCommitMessage,
  missingRefExitCode,
  stagedChangesExitCode,
  temporaryClonePrefix,
} from './history-store.consts';
import {
  type GitBranchHistoryStoreOptions,
  type GitCommandOptions,
  type GitCommandResult,
  type GitHistoryLocation,
  type HistoryClone,
  type HistoryStore,
  type HistoryStoreChange,
} from './history-store.interfaces';

const execFileAsync = promisify(execFile);

/**
 * Throw unless git takes the branch name as exactly one plain branch: no option, no range, no lock file
 *
 * @param branch branch of the options
 */
function validateBranch(branch: string): void {
  const plain = historyBranchPattern.test(branch)
    && !branch.includes('..')
    && branch.split('/').every(component => component !== '' && !component.startsWith('.') && !component.endsWith('.lock'));
  if (!plain) {
    throw new Error(`gitBranchHistoryStore: invalid branch "${branch}"`);
  }
}

/**
 * Throw if git would read the remote as an option
 *
 * @param remote remote of the options
 */
function validateRemote(remote: string): void {
  if (remote === '' || remote.startsWith('-')) {
    throw new Error(`gitBranchHistoryStore: invalid remote "${remote}"`);
  }
}

/**
 * Throw unless the folder of the history stays inside the clone and outside its `.git`
 *
 * @param historyPath path of the options
 */
function validatePath(historyPath: string): void {
  const segments = path.posix.normalize(historyPath.replaceAll('\\', '/')).split('/');
  const inside = !path.isAbsolute(historyPath)
    && !path.win32.isAbsolute(historyPath)
    && !historyPath.split(/[/\\]/).includes('..')
    && segments[0] !== '.'
    && segments[0] !== '.git';
  if (!inside) {
    throw new Error(`gitBranchHistoryStore: invalid path "${historyPath}"`);
  }
}

/**
 * Hide the credentials of URLs (`https://user:token@host`) and of authorization headers in git output
 *
 * @param text output or message of git
 */
function redactCredentials(text: string): string {
  return text
    .replaceAll(/(\w+:\/\/)[^/\s@]+@/g, '$1***@')
    .replaceAll(/(authorization:\s*\w+\s+)\S+/gi, '$1***');
}

/**
 * Exit code of a git command that ran and failed, `undefined` if it could not start or was killed
 *
 * @param error rejection of execFile
 */
function exitCodeOf(error: unknown): number | undefined {
  return error instanceof Error && 'code' in error && typeof error.code === 'number' ? error.code : undefined;
}

/**
 * What git printed on stderr, or the error itself if it printed nothing
 *
 * @param error rejection of execFile
 */
function stderrOf(error: unknown): string {
  const stderr = error instanceof Error && 'stderr' in error && typeof error.stderr === 'string' ? error.stderr.trim() : '';
  return stderr === '' ? String(error) : stderr;
}

/**
 * Subcommand of a git command line, after the `-c <config>` pairs that precede it
 *
 * @param arguments_ arguments of git
 */
function subcommandOf(arguments_: string[]): string {
  return arguments_.find((argument, index) => !argument.startsWith('-') && arguments_[index - 1] !== '-c') ?? '';
}

/**
 * Run git without a shell and without prompts. Rejects with the command and its redacted stderr unless it exits with 0 or an allowed code.
 *
 * @param arguments_ arguments of git, operands after `--`
 * @param options working directory and accepted exit codes
 */
async function runGit(arguments_: string[], options: GitCommandOptions): Promise<GitCommandResult> {
  try {
    const {stdout} = await execFileAsync('git', arguments_, {
      cwd: options.cwd,
      encoding: 'utf8',
      timeout: gitTimeoutMilliseconds,
      maxBuffer: gitMaxBufferBytes,
      env: {...process.env, ...gitPromptlessEnvironment},
    });
    return {exitCode: 0, stdout};
  } catch (error) {
    const exitCode = exitCodeOf(error);
    if (exitCode !== undefined && options.allowedExitCodes?.includes(exitCode) === true) {
      return {exitCode, stdout: ''};
    }

    // oxlint-disable-next-line eslint/preserve-caught-error -- the error of execFile names the full command line, which may hold the credentials of the remote URL
    throw new Error(`gitBranchHistoryStore: git ${subcommandOf(arguments_)} failed: ${redactCredentials(stderrOf(error))}`);
  }
}

/**
 * URL of the remote: a URL is used as is, a name is looked up in the repository of the working directory
 *
 * @param remote name or URL of the remote
 */
async function resolveRemoteUrl(remote: string): Promise<string> {
  if (remote.includes('://') || remote.includes('@')) {
    return remote;
  }

  const {stdout} = await runGit(['remote', 'get-url', '--', remote], {cwd: process.cwd()});
  return stdout.trim();
}

/**
 * Copy the plain files of `source` into `target`, without folders and symbolic links
 *
 * @param source folder of the history in the clone
 * @param target local history folder
 */
async function copyPlainFiles(source: string, target: string): Promise<void> {
  if (!fs.existsSync(source)) {
    return;
  }

  const entries = await fs.promises.readdir(source, {withFileTypes: true});
  await Promise.all(entries.filter(entry => entry.isFile()).map(async entry => fs.promises.copyFile(path.join(source, entry.name), path.join(target, entry.name))));
}

/**
 * Run `work` in a fresh temporary clone of the history branch, which is removed afterwards whether it succeeds or not.
 * The clone has no commit when the branch does not exist yet, so its first commit starts the branch as an orphan.
 *
 * @param target remote, branch and folder of the history
 * @param work steps in the clone, told whether the branch exists
 */
async function withHistoryClone(target: GitHistoryLocation, work: (clone: HistoryClone) => Promise<void>): Promise<void> {
  const remoteUrl = await resolveRemoteUrl(target.remote);
  const directory = await fs.promises.mkdtemp(path.join(os.tmpdir(), temporaryClonePrefix));
  try {
    await runGit(['init', '--quiet'], {cwd: directory});
    const reference = `refs/heads/${target.branch}`;
    const listing = await runGit(['ls-remote', '--exit-code', '--heads', '--', remoteUrl, reference], {cwd: directory, allowedExitCodes: [missingRefExitCode]});
    const exists = listing.exitCode !== missingRefExitCode;
    if (exists) {
      await runGit(['fetch', '--quiet', '--depth=1', '--no-tags', '--', remoteUrl, reference], {cwd: directory});
      await runGit(['checkout', '--quiet', '--detach', 'FETCH_HEAD'], {cwd: directory});
    }

    await work({
      directory,
      exists,
      remoteUrl,
      reference,
    });
  } finally {
    await fs.promises.rm(directory, {recursive: true, force: true});
  }
}

/**
 * Fill `directory` with the history of the branch, through a temporary clone that is always removed
 *
 * @param target remote, branch and folder of the history
 * @param directory local history folder
 */
async function pullHistory(target: GitHistoryLocation, directory: string): Promise<void> {
  await fs.promises.mkdir(directory, {recursive: true});
  await withHistoryClone(target, async clone => {
    if (clone.exists) {
      await copyPlainFiles(path.join(clone.directory, target.historyPath), directory);
    }
  });
}

/**
 * Throw unless every name of the change is a plain file name and every written record exists, so no path leaves the history folder
 *
 * @param change records written and deleted by the run
 */
function validateChange(change: HistoryStoreChange): void {
  const invalid = [...change.written, ...change.deleted].find(name => name !== path.basename(name) || name === '..' || name === '.' || name.includes('\\'));
  if (invalid !== undefined) {
    throw new Error(`gitBranchHistoryStore: invalid file name "${invalid}"`);
  }

  const missing = change.written.find(name => !fs.existsSync(path.join(change.directory, name)));
  if (missing !== undefined) {
    throw new Error(`gitBranchHistoryStore: written file "${missing}" does not exist in ${change.directory}`);
  }
}

/**
 * Commit the records of the change to the history folder of the branch and push it, never forced
 *
 * @param target remote, branch and folder of the history
 * @param change records written and deleted by the run
 */
async function pushHistory(target: GitHistoryLocation, change: HistoryStoreChange): Promise<void> {
  validateChange(change);
  if (change.written.length === 0 && change.deleted.length === 0) {
    return;
  }

  await withHistoryClone(target, async clone => {
    const historyFolder = path.join(clone.directory, target.historyPath);
    await fs.promises.mkdir(historyFolder, {recursive: true});
    await Promise.all(change.written.map(async name => fs.promises.copyFile(path.join(change.directory, name), path.join(historyFolder, name))));
    if (change.deleted.length > 0) {
      await runGit(['rm', '--quiet', '--ignore-unmatch', '--', ...change.deleted.map(name => path.posix.join(target.historyPath, name))], {cwd: clone.directory});
    }

    await runGit(['add', '--all', '--', target.historyPath], {cwd: clone.directory});
    const staged = await runGit(['diff', '--cached', '--quiet'], {cwd: clone.directory, allowedExitCodes: [stagedChangesExitCode]});
    if (staged.exitCode !== stagedChangesExitCode) {
      return;
    }

    await runGit([...historyCommitIdentity, 'commit', '--quiet', '--no-verify', '--message', historyCommitMessage], {cwd: clone.directory});
    await runGit(['push', '--quiet', '--no-verify', '--', clone.remoteUrl, `HEAD:${clone.reference}`], {cwd: clone.directory});
  });
}

/**
 * History store that keeps the records in a folder of a git branch, e.g. an orphan branch of the repository under test.
 * Every call works in its own temporary clone, never in the checkout of the user, and the options are checked when the store is created.
 *
 * @param options branch, remote and folder of the history
 */
export function gitBranchHistoryStore(options: GitBranchHistoryStoreOptions): HistoryStore {
  validateBranch(options.branch);
  const remote = options.remote ?? defaultHistoryRemote;
  validateRemote(remote);
  const historyPath = options.path ?? defaultHistoryPath;
  validatePath(historyPath);

  return {
    async pull(directory) {
      await pullHistory({remote, branch: options.branch, historyPath}, directory);
    },
    async push(change) {
      await pushHistory({remote, branch: options.branch, historyPath}, change);
    },
  };
}
