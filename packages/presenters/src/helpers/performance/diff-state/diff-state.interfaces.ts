/**
 * Flattened application state of one test or step, leaf path to its value as a string
 */
export type StateSnapshot = Record<string, string>;

/**
 * Value of a path in the baseline and in the current run
 */
export type StateChange = {
  before: string;
  after: string;
};

/**
 * Paths that differ between a baseline and the current state, each record sorted by path
 */
export type StateDiff = {
  added: StateSnapshot;
  removed: StateSnapshot;
  changed: Record<string, StateChange>;
};

/**
 * Paths left out of a state and values replaced before it is compared or written
 */
export type StateMaskOptions = {
  /**
   * Globs (`*` any text, dots included, `?` one character) of paths dropped from both sides
   */
  ignorePaths?: readonly string[] | undefined;

  /**
   * Glob of a path to the placeholder that replaces its value, the first matching glob wins
   */
  maskPaths?: Readonly<Record<string, string>> | undefined;

  /**
   * Pattern of path segments whose values are masked, `false` turns the default secret mask off
   */
  secretPattern?: RegExp | false | undefined;
};

/**
 * Compiled glob of a path and the placeholder of its value
 */
export type PathMask = {
  pattern: RegExp;
  placeholder: string;
};
