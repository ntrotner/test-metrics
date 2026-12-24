/**
 * Caps on the output of a flattened state, a value that is not a positive integer falls back to its default
 */
export type FlattenStateLimits = {
  /**
   * Most leaf paths kept, in insertion order
   */
  maxPaths: number;

  /**
   * Most path segments, containers below are dropped
   */
  maxDepth: number;
};

/**
 * A value met while walking the state, with the path that leads to it
 */
export type StateNode = {
  value: unknown;
  path: string;

  /**
   * Segments of the path, 0 for the root
   */
  depth: number;

  /**
   * Containers on the path to the value, which guard against cycles
   */
  ancestors: readonly unknown[];
};
