/* eslint-disable @typescript-eslint/naming-convention -- mirrors the heap snapshot format */
type Node = {name: string; type?: string; detached?: boolean};

const nodeTypes = ['hidden', 'object', 'native', 'synthetic', 'string', 'closure'];

/**
 * Snapshot whose root holds every given node
 */
export const heapSnapshotJson = (nodes: Node[]) => JSON.stringify({
  snapshot: {
    meta: {
      node_fields: ['type', 'name', 'id', 'self_size', 'edge_count', 'detachedness'],
      node_types: [nodeTypes],
      edge_fields: ['type', 'name_or_index', 'to_node'],
      edge_types: [['property', 'weak']],
    },
  },
  nodes: [
    [nodeTypes.indexOf('synthetic'), 0, 1, 0, nodes.length, 0],
    ...nodes.map(({type = 'object', detached = false}, index) => [nodeTypes.indexOf(type), index + 1, index + 2, 8, 0, detached ? 2 : 0]),
  ].flat(),
  edges: nodes.flatMap((_, index) => [0, 0, (index + 1) * 6]),
  strings: ['', ...nodes.map(({name}) => name)],
});
