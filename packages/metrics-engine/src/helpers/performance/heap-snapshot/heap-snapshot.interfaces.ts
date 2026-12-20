/**
 * Objects of a class that were added between two heap snapshots
 */
export type HeapDiffClass = {
  /**
   * Constructor name, or the node type in parentheses, e.g. `(string)`
   */
  name: string;
  count: number;

  /**
   * Bytes held by the objects themselves, without the objects they reference
   */
  selfSize: number;
};

/**
 * Objects that are in the later snapshot, but not in the earlier one
 */
export type HeapDiff = {
  addedObjects: number;
  addedBytes: number;

  /**
   * Added DOM nodes that are not part of the document anymore, a common leak
   */
  detachedNodes: number;

  /**
   * Classes with the most added bytes first
   */
  topClasses: HeapDiffClass[];
};

/**
 * Minimal shape of the `.heapsnapshot` format
 */
export type HeapSnapshotJson = {
  snapshot: {
    meta: {

      node_fields: string[];

      node_types: [string[], ...unknown[]];
    };
  };
  nodes: number[];
  strings: string[];
};

/**
 * Node of a heap snapshot, as needed for a diff
 */
export type HeapNode = {
  id: number;
  className: string;
  selfSize: number;
  detached: boolean;
};
