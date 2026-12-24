/**
 * JSON value an observer attaches to a test or step next to its numeric metrics, e.g. a store state.
 * Only what survives `JSON.stringify` unchanged: no functions, `undefined`, non-finite numbers or class instances.
 */
// eslint-disable-next-line @typescript-eslint/no-restricted-types -- JSON has null, not undefined
export type Snapshot = string | number | boolean | null | Snapshot[] | {[key: string]: Snapshot};

/**
 * Snapshots of one target by their name
 */
export type SnapshotMap = Record<string, Snapshot>;

/**
 * Records named snapshots during a hook. A value that is no JSON, too large or has an empty name is dropped
 * with a warning instead of throwing, and the last value of a name wins.
 */
export type SnapshotRecorder = {
  recordSnapshot(name: string, value: unknown): void;
};

/**
 * Whether observers may record snapshots, and the size limit of each one
 */
export type SnapshotOptions = {
  /**
   * Off by default, as app state may hold secrets
   */
  enabled: boolean;

  /**
   * Largest snapshot in bytes of its UTF-8 JSON, larger ones are dropped
   */
  maxBytes: number;
};
