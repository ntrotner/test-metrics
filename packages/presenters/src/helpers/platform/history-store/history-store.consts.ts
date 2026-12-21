/**
 * Remote of the git branch history store when none is given
 */
export const defaultHistoryRemote = 'origin';

/**
 * Folder of the history on the branch when none is given
 */
export const defaultHistoryPath = 'performance-history';

/**
 * Characters a history branch may contain; the first one can't be a dash or a dot, so git never reads it as an option
 */
export const historyBranchPattern = /^[A-Za-z\d][A-Za-z\d./-]*$/;

/**
 * Milliseconds a single git command may run before it is killed, long enough for a fetch of a large history
 */
export const gitTimeoutMilliseconds = 120_000;

/**
 * Bytes of output a single git command may print
 */
export const gitMaxBufferBytes = 16 * 1024 * 1024;

/**
 * Environment of every git command: fail instead of waiting for credentials on a terminal nobody watches
 */
export const gitPromptlessEnvironment = {
  /* eslint-disable @typescript-eslint/naming-convention -- environment variables of git */
  GIT_TERMINAL_PROMPT: '0',
  GIT_ASKPASS: '',
  /* eslint-enable @typescript-eslint/naming-convention -- only the git variables above */
} as const;

/**
 * Variables that point git at a repository other than the one of its working directory, e.g. those a git hook of the
 * user exports. The temporary clone runs without them, so its commands never touch the checkout of the user.
 */
export const repositoryEnvironmentVariables = new Set<string>([
  'GIT_DIR',
  'GIT_WORK_TREE',
  'GIT_INDEX_FILE',
  'GIT_OBJECT_DIRECTORY',
  'GIT_ALTERNATE_OBJECT_DIRECTORIES',
  'GIT_COMMON_DIR',
  'GIT_NAMESPACE',
  'GIT_CEILING_DIRECTORIES',
]);

/**
 * Exit code of `git ls-remote --exit-code` when the remote has no matching ref
 */
export const missingRefExitCode = 2;

/**
 * Exit code of `git config --get-regexp` when no key matches
 */
export const missingConfigExitCode = 1;

/**
 * Keys of the authorization headers git sends to a remote, e.g. `http.https://github.com/.extraheader` of actions/checkout
 */
export const authorizationHeaderKeyPattern = String.raw`^http\.(.+\.)?extraheader$`;

/**
 * Exit code of `git diff --cached --quiet` when something is staged
 */
export const stagedChangesExitCode = 1;

/**
 * Key of the authorization header git sends to every remote, without a URL
 */
export const unscopedAuthorizationHeaderKey = 'http.extraheader';

/**
 * Parts of the stderr of a push that another writer moved the branch first: a rejection as not a fast-forward, or a
 * ref update that lost the race on the remote. Only these are worth a rebase and another attempt.
 */
export const retriablePushRejectionPatterns = [
  /\((?:fetch first|non-fast-forward)\)/,
  /\(incorrect old value provided\)/,
  /cannot lock ref/,
] as const;

/**
 * Pushes of one change in all, each after rebasing onto the writer that pushed first, before the store gives up
 */
export const historyPushAttempts = 3;

/**
 * Prefix of the temporary clone of every call
 */
export const temporaryClonePrefix = 'playwright-performance-history-';

/**
 * Author and committer of the history commits, given on the command line as the temporary clone has no identity
 * and the configured signing of the user would wait for a key nobody unlocks
 */
export const historyCommitIdentity = [
  '-c',
  'user.name=playwright-performance-reporter',
  '-c',
  'user.email=playwright-performance-reporter@users.noreply.github.com',
  '-c',
  'commit.gpgsign=false',
] as const;

/**
 * Message of every commit of the history store
 */
export const historyCommitMessage = 'chore(performance-history): update run records';
