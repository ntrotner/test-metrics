/**
 * Files of the history that changed in a run. Names are file names relative to `directory`, never paths.
 */
export type HistoryStoreChange = {
  /**
   * Local history folder, the `historyDir` of the comparison presenter
   */
  directory: string;

  /**
   * Records written into `directory` by this run
   */
  written: string[];

  /**
   * Records deleted from `directory` by this run. A store ignores names it doesn't hold.
   */
  deleted: string[];
};

/**
 * Remote copy of the history of the comparison presenter, e.g. a git branch or a bucket.
 * The local `historyDir` stays the working copy: the store fills it before the history is read and persists the changes of a run.
 * A failing store never fails the run, the presenter logs a warning and continues on the local files.
 */
export type HistoryStore = {
  /**
   * Download the records into `directory` before the history is read. Called once per presenter.
   */
  pull(directory: string): Promise<void>;

  /**
   * Persist the records written by this run and apply the deletions of pruning
   */
  push(change: HistoryStoreChange): Promise<void>;
};

/**
 * Where `gitBranchHistoryStore` keeps the history
 */
export type GitBranchHistoryStoreOptions = {
  /**
   * Branch that holds the history, created as an orphan branch on the first push
   */
  branch: string;

  /**
   * Name of a remote of the current repository, or a URL. Defaults to `origin`.
   */
  remote?: string | undefined;

  /**
   * Folder of the history on the branch, relative to its root. Defaults to `performance-history`.
   */
  path?: string | undefined;
};

/**
 * How `runGit` runs a git command
 */
export type GitCommandOptions = {
  /**
   * Working directory of the command
   */
  cwd: string;

  /**
   * Exit codes besides 0 that are an answer, not a failure
   */
  allowedExitCodes?: number[] | undefined;

  /**
   * Whether the command reads the checkout of the user, and so keeps the git variables of the environment that point at it
   */
  checkout?: boolean | undefined;
};

/**
 * Remote of the history as git reaches it
 */
export type ResolvedRemote = {
  /**
   * The URL as given, or the one `git remote get-url` returns for a name
   */
  url: string;

  /**
   * Whether the options named a remote of the checkout instead of giving its URL
   */
  named: boolean;
};

/**
 * What the history folder of a clone is: missing, a real folder, or something else, e.g. a symbolic link a remote branch holds
 */
export type HistoryFolderState = 'missing' | 'directory' | 'other';

/**
 * Outcome of a git command that did not fail
 */
export type GitCommandResult = {
  exitCode: number;
  stdout: string;
};

/**
 * Validated options of `gitBranchHistoryStore`, with the defaults applied
 */
export type GitHistoryLocation = {
  remote: string;
  branch: string;
  historyPath: string;
};

/**
 * Temporary clone of the history branch and where it fetches from and pushes to
 */
export type HistoryCloneLocation = {
  /**
   * Folder of the clone
   */
  directory: string;

  /**
   * Resolved URL of the remote
   */
  remoteUrl: string;

  /**
   * Full name of the branch, `refs/heads/<branch>`
   */
  reference: string;
};

/**
 * Temporary clone of the history branch that a pull or push works in
 */
export type HistoryClone = HistoryCloneLocation & {
  /**
   * Whether the branch exists on the remote; without it the clone has no commit yet
   */
  exists: boolean;
};
