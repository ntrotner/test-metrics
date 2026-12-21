/**
 * Files of the history that changed in a run. Names are file names relative to `directory`, never paths.
 */
// fallow-ignore-next-line unused-type -- public API, consumed once the presenter pushes and the package exports it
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
