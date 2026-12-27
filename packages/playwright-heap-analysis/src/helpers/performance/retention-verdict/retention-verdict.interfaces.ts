/**
 * What one heap snapshot retains
 */
export type RetainedObjects = {
  /**
   * Amount of JavaScript and native objects by their clean class name
   */
  classes: Map<string, number>;

  /**
   * DOM nodes outside of the document, of all tags together
   */
  detachedNodes: number;
};

/**
 * Known growth that does not fail a check, in objects per repetition; nothing is tolerated by default
 */
export type RetentionAllowances = {
  /**
   * Growth of single classes by their exact name as a failure prints it, e.g. `Cart` or `<div>`; never applies to `detachedNodes`
   */
  classes?: Record<string, number> | undefined;

  /**
   * Growth of the detached DOM nodes of all tags together; never applies to a class, so a tag may need its own entry in `classes`
   */
  detachedNodes?: number | undefined;
};

/**
 * What growth has to reach and exceed to fail a check
 */
export type RetentionLimits = {
  repetitions: number;
  allow?: RetentionAllowances | undefined;
};

/**
 * A class, or the detached DOM nodes in total, that grew by at least one object per repetition and by more than allowed
 */
export type RetentionViolation = ({kind: 'class'; className: string} | {kind: 'detached'}) & {
  /**
   * Amount in the later snapshot
   */
  count: number;

  /**
   * How many more than in the earlier snapshot
   */
  growth: number;

  /**
   * Growth per repetition that would have been tolerated, 0 if none
   */
  allowed: number;
};

/**
 * What the message of a failure tells besides the violations
 */
export type RetentionContext = {
  repetitions: number;
  snapshotPaths: readonly [before: string, after: string];
};
