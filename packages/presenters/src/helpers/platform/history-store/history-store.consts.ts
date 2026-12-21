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
 * Exit code of `git ls-remote --exit-code` when the remote has no matching ref
 */
export const missingRefExitCode = 2;

/**
 * Prefix of the temporary clone of every call
 */
export const temporaryClonePrefix = 'playwright-performance-history-';
