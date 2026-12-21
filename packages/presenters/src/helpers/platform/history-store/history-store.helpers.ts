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
  Logger,
} from '@test-metrics/core';
import {
  authorizationHeaderKeyPattern,
  defaultHistoryPath,
  defaultHistoryRemote,
  gitMaxBufferBytes,
  gitPromptlessEnvironment,
  gitTimeoutMilliseconds,
  historyBranchPattern,
  historyCommitIdentity,
  historyCommitMessage,
  historyPushAttempts,
  missingConfigExitCode,
  missingRefExitCode,
  repositoryEnvironmentVariables,
  retriablePushRejectionPatterns,
  stagedChangesExitCode,
  temporaryClonePrefix,
  unscopedAuthorizationHeaderKey,
} from './history-store.consts';
import {
  type GitBranchHistoryStoreOptions,
  type GitCommandOptions,
  type GitCommandResult,
  type GitHistoryLocation,
  type HistoryClone,
  type HistoryCloneLocation,
  type HistoryFolderState,
  type HistoryStore,
  type HistoryStoreChange,
  type ResolvedRemote,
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
    && !branch.includes('@{')
    && !branch.endsWith('.')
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
 * Hide the credentials of URLs (`https://user:token@host`), of authorization headers and of every `extraheader` value in git output
 *
 * @param text output or message of git
 */
function redactCredentials(text: string): string {
  return text
    .replaceAll(/(\w+:\/\/)[^/\s@]+@/g, '$1***@')
    .replaceAll(/(authorization:\s*\w+\s+)\S+/gi, '$1***')
    .replaceAll(/(extraheader[\s=:]+)\S.*$/gim, '$1***');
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
 * Environment of a git command: without prompts, and in the temporary clone without the variables that would send it to another repository
 *
 * @param checkout whether the command reads the checkout of the user
 */
function gitEnvironment(checkout: boolean): NodeJS.ProcessEnv {
  const inherited = checkout ? process.env : Object.fromEntries(Object.entries(process.env).filter(([name]) => !repositoryEnvironmentVariables.has(name)));
  return {...inherited, ...gitPromptlessEnvironment};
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
      env: gitEnvironment(options.checkout === true),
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
async function resolveRemote(remote: string): Promise<ResolvedRemote> {
  if (remote.includes('://') || remote.includes('@')) {
    return {url: remote, named: false};
  }

  const {stdout} = await runGit(['remote', 'get-url', '--', remote], {cwd: process.cwd(), checkout: true});
  return {url: stdout.trim(), named: true};
}

/**
 * Whether git sends the header of `key` to the remote: a key scoped to a URL only to the remotes under it, an unscoped
 * key only to a remote of the checkout, never to a URL the options name, which may belong to someone else
 *
 * @param key key of the config entry, e.g. `http.https://github.com/.extraheader`
 * @param remote remote of the history
 */
function isHeaderForRemote(key: string, remote: ResolvedRemote): boolean {
  if (key.toLowerCase() === unscopedAuthorizationHeaderKey) {
    return remote.named;
  }

  const scope = key.slice('http.'.length, -'.extraheader'.length);
  return scope !== '' && remote.url.startsWith(scope);
}

/**
 * Copy the `http.<url>.extraheader` entries of the checkout that belong to the remote into the local config of the clone,
 * as actions/checkout keeps its token there instead of in the remote URL. Best effort: without an entry the remote may
 * still accept the clone. The values go to git as arguments only and never into a message.
 *
 * @param clone folder of the temporary clone
 * @param remote remote of the history
 */
async function copyAuthorizationHeaders(clone: string, remote: ResolvedRemote): Promise<void> {
  const {stdout} = await runGit(['config', '--get-regexp', authorizationHeaderKeyPattern], {cwd: process.cwd(), allowedExitCodes: [missingConfigExitCode], checkout: true});
  const entries = stdout.split('\n').filter(line => line.includes(' ') && isHeaderForRemote(line.slice(0, line.indexOf(' ')), remote));
  for (const entry of entries) {
    const separator = entry.indexOf(' ');
    // eslint-disable-next-line no-await-in-loop -- git locks the config file, so the entries are added one after another
    await runGit(['config', '--local', '--add', entry.slice(0, separator), entry.slice(separator + 1)], {cwd: clone});
  }
}

/**
 * What the history folder of the clone is, looking at every folder on the way without following a symbolic link,
 * as the branch comes from the remote and may point the folder anywhere on the machine
 *
 * @param clone folder of the temporary clone
 * @param historyPath folder of the history, relative to the clone
 */
function historyFolderState(clone: string, historyPath: string): HistoryFolderState {
  let folder = clone;
  for (const segment of path.normalize(historyPath).split(path.sep).filter(name => name !== '')) {
    folder = path.join(folder, segment);
    const stats = fs.lstatSync(folder, {throwIfNoEntry: false});
    if (stats === undefined) {
      return 'missing';
    }

    if (!stats.isDirectory()) {
      return 'other';
    }
  }

  return 'directory';
}

/**
 * Copy the plain files of the history folder of the clone into `target`, without folders and symbolic links.
 * A history folder that is not a real folder, e.g. a symbolic link, is skipped with a warning.
 *
 * @param clone folder of the temporary clone
 * @param historyPath folder of the history, relative to the clone
 * @param target local history folder
 */
async function copyPlainFiles(clone: string, historyPath: string, target: string): Promise<void> {
  const state = historyFolderState(clone, historyPath);
  if (state === 'other') {
    Logger.warning(`gitBranchHistoryStore: skipped the history "${historyPath}" of the branch, it is not a folder`);
  }

  if (state !== 'directory') {
    return;
  }

  const source = path.join(clone, historyPath);
  const entries = await fs.promises.readdir(source, {withFileTypes: true});
  await Promise.all(entries.filter(entry => entry.isFile()).map(async entry => fs.promises.copyFile(path.join(source, entry.name), path.join(target, entry.name))));
}

/**
 * Fetch the history branch into `FETCH_HEAD` of the clone, if the remote has it
 *
 * @param clone temporary clone, its remote and branch
 * @param fetchOptions extra options of the fetch, e.g. its depth
 */
async function fetchBranch(clone: HistoryCloneLocation, fetchOptions: string[]): Promise<boolean> {
  const listing = await runGit(['ls-remote', '--exit-code', '--heads', '--', clone.remoteUrl, clone.reference], {cwd: clone.directory, allowedExitCodes: [missingRefExitCode]});
  if (listing.exitCode === missingRefExitCode) {
    return false;
  }

  await runGit(['fetch', '--quiet', '--no-tags', ...fetchOptions, '--', clone.remoteUrl, clone.reference], {cwd: clone.directory});
  return true;
}

/**
 * Replay the commit of the clone onto the branch as another writer left it. A conflict aborts the rebase and rejects.
 * The fetch is not shallow, so it reaches the commit the clone started from and the rebase replays only the new one.
 *
 * @param clone temporary clone with the commit of this run
 */
async function rebaseOntoRemote(clone: HistoryCloneLocation): Promise<void> {
  if (!await fetchBranch(clone, [])) {
    return;
  }

  try {
    await runGit([...historyCommitIdentity, 'rebase', '--quiet', 'FETCH_HEAD'], {cwd: clone.directory});
  } catch (error) {
    await abortRebase(clone.directory);
    throw error;
  }
}

/**
 * Abort the rebase of the clone. A failure is only logged: the clone is removed right after, and the error of the rebase is what the caller needs.
 *
 * @param clone folder of the temporary clone
 */
async function abortRebase(clone: string): Promise<void> {
  try {
    await runGit(['rebase', '--abort'], {cwd: clone});
  } catch (error) {
    Logger.warning(`gitBranchHistoryStore: could not abort the rebase of the temporary clone, which is removed anyway: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/**
 * Whether a push failed because another writer moved the branch first, which a rebase and another attempt resolve
 *
 * @param error what `runGit` threw for the push, its message holding the redacted stderr
 */
function isRetriablePushRejection(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return retriablePushRejectionPatterns.some(pattern => pattern.test(message));
}

/**
 * Push the commit of the clone, never forced. A push rejected because a writer pushed first is rebased onto the branch
 * and tried again, up to `historyPushAttempts` times in all; any other failure rejects at once.
 *
 * @param clone temporary clone with the commit of this run
 * @param attempt number of this attempt, starting at 1
 */
async function pushWithRetry(clone: HistoryCloneLocation, attempt: number): Promise<void> {
  try {
    await runGit(['push', '--quiet', '--no-verify', '--', clone.remoteUrl, `HEAD:${clone.reference}`], {cwd: clone.directory});
  } catch (error) {
    if (!isRetriablePushRejection(error)) {
      throw error;
    }

    if (attempt >= historyPushAttempts) {
      throw new Error(`${error instanceof Error ? error.message : String(error)} (gave up after ${attempt} attempts)`, {cause: error});
    }

    await rebaseOntoRemote(clone);
    await pushWithRetry(clone, attempt + 1);
  }
}

/**
 * Run `work` in a fresh temporary clone of the history branch, which is removed afterwards whether it succeeds or not.
 * The clone has no commit when the branch does not exist yet, so its first commit starts the branch as an orphan.
 *
 * @param target remote, branch and folder of the history
 * @param work steps in the clone, told whether the branch exists
 */
async function withHistoryClone(target: GitHistoryLocation, work: (clone: HistoryClone) => Promise<void>): Promise<void> {
  const remote = await resolveRemote(target.remote);
  const directory = await fs.promises.mkdtemp(path.join(os.tmpdir(), temporaryClonePrefix));
  try {
    await runGit(['init', '--quiet'], {cwd: directory});
    await copyAuthorizationHeaders(directory, remote);
    const clone = {directory, remoteUrl: remote.url, reference: `refs/heads/${target.branch}`};
    const exists = await fetchBranch(clone, ['--depth=1']);
    if (exists) {
      await runGit(['checkout', '--quiet', '--detach', 'FETCH_HEAD'], {cwd: directory});
    }

    await work({...clone, exists});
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
      await copyPlainFiles(clone.directory, target.historyPath, directory);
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
    if (historyFolderState(clone.directory, target.historyPath) === 'other') {
      throw new Error(`gitBranchHistoryStore: the history "${target.historyPath}" of the branch is not a folder, e.g. a symbolic link`);
    }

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
    await pushWithRetry(clone, 1);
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
