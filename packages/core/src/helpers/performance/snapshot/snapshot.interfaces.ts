/**
 * State of one `isJsonValue` call: the values on the path from the root, to see a cycle, and the deepest depth at
 * which each object already passed, so a shared reference is not walked again at that depth or above
 */
export type SnapshotWalk = {
  readonly ancestors: Set<unknown>;
  readonly passedDepths: WeakMap<WeakKey, number>;
};
