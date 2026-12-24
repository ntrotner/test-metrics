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
 * Heap snapshot whose edges are present too, which a walk along the references needs
 */
export type HeapSnapshotGraphJson = HeapSnapshotJson & {
  snapshot: {
    meta: {

      edge_fields: string[];

      edge_types: [string[], ...unknown[]];
    };
  };
  edges: number[];
};

/**
 * Positions of the fields inside a node of the flat node list, -1 for an optional field the snapshot lacks
 */
export type HeapNodeLayout = {
  size: number;
  type: number;
  name: number;
  id: number;
  selfSize: number;
  edgeCount: number;
  detachedness: number;
};

/**
 * Positions of the fields inside an edge of the flat edge list
 */
export type HeapEdgeLayout = {
  size: number;
  type: number;
  target: number;
};

/**
 * Snapshot with everything a walk along its references needs
 */
export type HeapGraph = {
  snapshot: HeapSnapshotGraphJson;
  layout: HeapNodeLayout;
  edgeLayout: HeapEdgeLayout;
};

/**
 * Called with a node and its raw type, e.g. `object` or `native`
 */
export type HeapNodeVisitor = (node: HeapNode, type: string) => void;

/**
 * Called with a retained node, its raw type and its only holder, which is `undefined` if several nodes keep it alive
 */
export type RetainedHeapNodeVisitor = (node: HeapNode, type: string, onlyHolder: HeapHolder | undefined) => void;

/**
 * Node that keeps another one alive
 */
export type HeapHolder = {
  type: string;

  /**
   * Constructor name, or the node type in parentheses, e.g. `(array)`
   */
  className: string;
};

/**
 * Node of a heap snapshot, as needed for a diff
 */
type HeapNode = {
  id: number;
  className: string;
  selfSize: number;
  detached: boolean;
};
