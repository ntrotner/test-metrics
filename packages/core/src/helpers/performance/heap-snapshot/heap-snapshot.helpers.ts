import {
  allocationSiteName,
  detachedValue,
  namedTypes,
  defaultTopClasses,
  noSingleHolder,
  notRetained,
  weakEdgeType,
} from './heap-snapshot.consts';
import {
  isHeapSnapshotGraphJson,
  isHeapSnapshotJson,
} from './heap-snapshot.guards';
import {
  type HeapDiff,
  type HeapDiffClass,
  type HeapEdgeLayout,
  type HeapGraph,
  type HeapHolder,
  type HeapNodeLayout,
  type HeapNodeVisitor,
  type HeapSnapshotJson,
  type RetainedHeapNodeVisitor,
} from './heap-snapshot.interfaces';

/**
 * Parse a `.heapsnapshot` and verify its structure
 *
 * @param json heap snapshot
 */
function readSnapshot(json: string): HeapSnapshotJson {
  const snapshot: unknown = JSON.parse(json);
  if (!isHeapSnapshotJson(snapshot)) {
    throw new TypeError('Invalid heap snapshot: missing meta, nodes or strings');
  }

  return snapshot;
}

/**
 * Where the fields of a node are, which differs between versions of Chromium
 *
 * @param snapshot heap snapshot with the names of its node fields
 */
function readNodeLayout(snapshot: HeapSnapshotJson): HeapNodeLayout {
  const fields = snapshot.snapshot.meta.node_fields;
  const layout: HeapNodeLayout = {
    size: fields.length,
    type: fields.indexOf('type'),
    name: fields.indexOf('name'),
    id: fields.indexOf('id'),
    selfSize: fields.indexOf('self_size'),
    edgeCount: fields.indexOf('edge_count'),
    detachedness: fields.indexOf('detachedness'),
  };
  if (layout.type === -1 || layout.name === -1 || layout.id === -1 || layout.selfSize === -1) {
    throw new TypeError('Invalid heap snapshot: missing node fields');
  }

  return layout;
}

/**
 * Value of a node field, by its position in the flat node list
 *
 * @param nodes flat node list of the snapshot
 * @param position index of the field in the list
 */
function nodeField(nodes: number[], position: number): number {
  const value = nodes[position];
  if (value === undefined) {
    throw new TypeError('Invalid heap snapshot: node list ends inside a node');
  }

  return value;
}

/**
 * Type and class of the node at an offset
 *
 * @param snapshot heap snapshot
 * @param layout where the fields of a node are
 * @param offset index of the first field of the node in the flat node list
 */
function readClass({snapshot: {meta}, nodes, strings}: HeapSnapshotJson, layout: HeapNodeLayout, offset: number): HeapHolder {
  const type = meta.node_types[0][nodeField(nodes, offset + layout.type)] ?? 'unknown';
  return {type, className: namedTypes.has(type) ? strings[nodeField(nodes, offset + layout.name)] ?? '' : `(${type})`};
}

/**
 * Call back for the node at an offset, unless it is a synthetic one
 *
 * @param source snapshot, the layout of its nodes and the callback
 * @param offset index of the first field of the node in the flat node list
 */
function visitNode({snapshot, layout, visit}: {snapshot: HeapSnapshotJson; layout: HeapNodeLayout; visit: HeapNodeVisitor}, offset: number): void {
  const {nodes, strings} = snapshot;
  const {type, className} = readClass(snapshot, layout, offset);
  if (type === 'synthetic') {
    return;
  }

  const name = strings[nodeField(nodes, offset + layout.name)] ?? '';
  visit({
    id: nodeField(nodes, offset + layout.id),
    className,
    selfSize: nodeField(nodes, offset + layout.selfSize),
    detached: (layout.detachedness !== -1 && nodes[offset + layout.detachedness] === detachedValue) || name.startsWith('Detached '),
  }, type);
}

/**
 * Parse a `.heapsnapshot` and call back for every node
 *
 * @param json heap snapshot
 * @param visit called for every node
 */
export function forEachHeapNode(json: string, visit: HeapNodeVisitor): void {
  const snapshot = readSnapshot(json);
  const layout = readNodeLayout(snapshot);
  for (let offset = 0; offset < snapshot.nodes.length; offset += layout.size) {
    visitNode({snapshot, layout, visit}, offset);
  }
}

/**
 * Parse a `.heapsnapshot` with its edges, which a diff does not need and so does not check
 *
 * @param json heap snapshot
 */
function readGraph(json: string): HeapGraph {
  const snapshot = readSnapshot(json);
  const layout = readNodeLayout(snapshot);
  if (snapshot.nodes.length === 0) {
    throw new TypeError('Invalid heap snapshot: no nodes');
  }

  if (snapshot.nodes.length % layout.size !== 0) {
    throw new TypeError('Invalid heap snapshot: node list ends inside a node');
  }

  if (!isHeapSnapshotGraphJson(snapshot) || layout.edgeCount === -1) {
    throw new TypeError('Invalid heap snapshot: missing edge data');
  }

  const fields = snapshot.snapshot.meta.edge_fields;
  const edgeLayout: HeapEdgeLayout = {size: fields.length, type: fields.indexOf('type'), target: fields.indexOf('to_node')};
  if (edgeLayout.type === -1 || edgeLayout.target === -1) {
    throw new TypeError('Invalid heap snapshot: missing edge data');
  }

  return {snapshot, layout, edgeLayout};
}

/**
 * Position of the first edge of every node, as the edge list holds the edges in the order of their nodes
 *
 * @param graph snapshot with its edges
 */
function firstEdgePositions({snapshot: {nodes, edges}, layout, edgeLayout}: HeapGraph): Float64Array {
  const positions = new Float64Array(nodes.length / layout.size);
  let position = 0;
  for (let index = 0; index < positions.length; index++) {
    positions[index] = position;
    const edgeCount = nodeField(nodes, (index * layout.size) + layout.edgeCount);
    if (!Number.isSafeInteger(edgeCount) || edgeCount < 0) {
      throw new TypeError('Invalid heap snapshot: invalid edge count');
    }

    position += edgeCount * edgeLayout.size;
  }

  if (position !== edges.length) {
    throw new TypeError('Invalid heap snapshot: edge list does not match the edge counts');
  }

  return positions;
}

/**
 * Reject a snapshot with an edge that does not point to the start of a node, also where the walk never gets to
 *
 * @param graph snapshot with its edges
 */
function checkEdgeTargets({snapshot: {nodes, edges}, layout, edgeLayout}: HeapGraph): void {
  for (let position = edgeLayout.target; position < edges.length; position += edgeLayout.size) {
    const target = edges[position] ?? -1;
    if (nodes[target] === undefined || target % layout.size !== 0) {
      throw new TypeError('Invalid heap snapshot: edge to an unknown node');
    }
  }
}

/**
 * Indexes of the nodes that a node keeps alive itself, which an allocation site does with none
 *
 * @param graph snapshot with its edges
 * @param firstEdges position of the first edge of every node
 * @param index index of the holding node
 */
function heldNodes({snapshot: {snapshot: {meta}, nodes, edges, strings}, layout, edgeLayout}: HeapGraph, firstEdges: Float64Array, index: number): number[] {
  const held: number[] = [];
  if (strings[nodeField(nodes, (index * layout.size) + layout.name)] === allocationSiteName) {
    return held;
  }

  const end = firstEdges[index + 1] ?? edges.length;
  for (let position = firstEdges[index] ?? end; position < end; position += edgeLayout.size) {
    if (meta.edge_types[0][edges[position + edgeLayout.type] ?? -1] !== weakEdgeType) {
      held.push((edges[position + edgeLayout.target] ?? 0) / layout.size);
    }
  }

  return held;
}

/**
 * Index of the only holder of every node that the root keeps alive, or `noSingleHolder`, and `notRetained` for the others
 *
 * @param graph snapshot with its edges
 */
function findHolders(graph: HeapGraph): Int32Array {
  const firstEdges = firstEdgePositions(graph);
  checkEdgeTargets(graph);

  const holders = new Int32Array(firstEdges.length).fill(notRetained);
  holders[0] = noSingleHolder;
  // A list instead of recursion, as chains of references get deeper than the call stack
  const pending = [0];
  for (let index = pending.pop(); index !== undefined; index = pending.pop()) {
    for (const target of heldNodes(graph, firstEdges, index)) {
      if (holders[target] === notRetained) {
        holders[target] = index;
        pending.push(target);
      } else if (holders[target] !== index) {
        holders[target] = noSingleHolder;
      }
    }
  }

  return holders;
}

/**
 * Parse a `.heapsnapshot` and call back for every node something keeps alive: reachable from the root (node 0) without
 * weak edges and without the edges out of an allocation site
 *
 * @param json heap snapshot, with its edges
 * @param visit called for every retained node, in the order of the snapshot
 */
export function forEachRetainedHeapNode(json: string, visit: RetainedHeapNodeVisitor): void {
  const graph = readGraph(json);
  const {snapshot, layout} = graph;
  for (const [index, holder] of findHolders(graph).entries()) {
    if (holder === notRetained) {
      continue;
    }

    const onlyHolder = holder === noSingleHolder ? undefined : readClass(snapshot, layout, holder * layout.size);
    visitNode({
      snapshot,
      layout,
      visit(node, type) {
        visit(node, type, onlyHolder);
      },
    }, index * layout.size);
  }
}

/**
 * Ids of all nodes of a heap snapshot, which are stable across snapshots of the same session
 *
 * @param json content of a `.heapsnapshot` file
 */
export function heapSnapshotIds(json: string): Set<number> {
  const ids = new Set<number>();
  forEachHeapNode(json, node => ids.add(node.id));
  return ids;
}

/**
 * Objects of a heap snapshot that were not in an earlier snapshot, grouped by class
 *
 * @param earlierIds ids of the nodes of the earlier snapshot
 * @param laterJson later heap snapshot
 * @param topClasses amount of classes to report
 */
export function diffHeapSnapshots(earlierIds: Set<number>, laterJson: string, topClasses = defaultTopClasses): HeapDiff {
  const classes = new Map<string, HeapDiffClass>();
  const diff: HeapDiff = {
    addedObjects: 0, addedBytes: 0, detachedNodes: 0, topClasses: [],
  };

  forEachHeapNode(laterJson, node => {
    if (earlierIds.has(node.id)) {
      return;
    }

    diff.addedObjects++;
    diff.addedBytes += node.selfSize;
    if (node.detached) {
      diff.detachedNodes++;
    }

    const heapClass = classes.get(node.className) ?? {name: node.className, count: 0, selfSize: 0};
    heapClass.count++;
    heapClass.selfSize += node.selfSize;
    classes.set(node.className, heapClass);
  });

  diff.topClasses = [...classes.values()].toSorted((a, b) => b.selfSize - a.selfSize || b.count - a.count).slice(0, topClasses);
  return diff;
}
