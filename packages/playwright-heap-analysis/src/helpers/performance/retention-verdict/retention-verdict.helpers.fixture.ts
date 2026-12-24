/* eslint-disable @typescript-eslint/naming-convention -- mirrors the heap snapshot format */
type Node = {name: string; type?: string; detached?: boolean; heldBy?: string[]};

const nodeTypes = ['hidden', 'object', 'native', 'synthetic', 'string', 'closure'];
const rootName = '';

/**
 * Snapshot whose root holds every given node, unless its `heldBy` names the nodes that do, `''` being the root
 */
export const heapSnapshotJson = (nodes: Node[]) => {
  const names = [rootName, ...nodes.map(({name}) => name)];
  const edgesOf = (holder: string) => nodes.flatMap(({heldBy = [rootName]}, index) => heldBy.includes(holder) ? [[0, 0, (index + 1) * 6]] : []);

  return JSON.stringify({
    snapshot: {
      meta: {
        node_fields: ['type', 'name', 'id', 'self_size', 'edge_count', 'detachedness'],
        node_types: [nodeTypes],
        edge_fields: ['type', 'name_or_index', 'to_node'],
        edge_types: [['property', 'weak']],
      },
    },
    nodes: [
      [nodeTypes.indexOf('synthetic'), 0, 1, 0, edgesOf(rootName).length, 0],
      ...nodes.map(({name, type = 'object', detached = false}, index) => [nodeTypes.indexOf(type), index + 1, index + 2, 8, edgesOf(name).length, detached ? 2 : 0]),
    ].flat(),
    edges: names.flatMap(name => edgesOf(name).flat()),
    strings: names,
  });
};
