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
 * A class, or the detached DOM nodes in total, that grew by at least one object per repetition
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
};

/**
 * What the message of a failure tells besides the violations
 */
export type RetentionContext = {
  repetitions: number;
  snapshotPaths: readonly [before: string, after: string];
};
