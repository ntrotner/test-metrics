/* eslint-disable @typescript-eslint/naming-convention -- mirrors the heap snapshot format */
import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  diffHeapSnapshots,
  forEachHeapNode,
  forEachRetainedHeapNode,
  heapSnapshotIds,
} from './heap-snapshot.helpers';

const types = ['hidden', 'array', 'string', 'object', 'code', 'closure', 'regexp', 'number', 'native', 'synthetic'];
const strings = ['', 'Cart', 'HTMLDivElement', 'Detached HTMLSpanElement', 'onclick', 'Window'];

/**
 * Snapshot in the format of Chromium, with the fields of the nodes (by default type, name, id, self size and detachedness)
 * flattened into one list
 */
const snapshot = (nodes: number[][], fields = ['type', 'name', 'id', 'self_size', 'detachedness']) => JSON.stringify({
  snapshot: {meta: {node_fields: fields, node_types: [types, 'string', 'number']}},
  nodes: nodes.flat(),
  strings,
});

const before = snapshot([
  [9, 0, 1, 0, 0],
  [3, 5, 3, 100, 0],
  [3, 1, 5, 40, 0],
]);
const after = snapshot([
  [9, 0, 1, 0, 0],
  [3, 5, 3, 100, 0],
  [3, 1, 5, 40, 0],
  [3, 1, 7, 40, 0],
  [3, 1, 9, 40, 0],
  [8, 2, 11, 120, 2],
  [8, 3, 13, 80, 0],
  [2, 0, 15, 16, 0],
  [5, 4, 17, 32, 0],
]);

const edgeTypes = ['context', 'element', 'property', 'internal', 'hidden', 'shortcut', 'weak'];

type Edge = {from: string; to: string; type?: string};

/**
 * Snapshot of a graph, where a node's name is its class and node 0 is the root; `overrides` replace parts of the parsed result
 */
const graph = (names: string[], edges: Edge[], overrides: {meta?: Record<string, unknown>; nodes?: unknown[]; edges?: unknown} = {}) => {
  const fields = ['type', 'name', 'id', 'self_size', 'edge_count', 'detachedness'];
  const ofNode = (name: string) => edges.filter(({from}) => from === name);
  return JSON.stringify({
    snapshot: {
      meta: {
        node_fields: fields,
        node_types: [types, 'string', 'number'],
        edge_fields: ['type', 'name_or_index', 'to_node'],
        edge_types: [edgeTypes, 'string_or_number', 'node'],
        ...overrides.meta,
      },
    },
    nodes: overrides.nodes ?? names.flatMap((name, index) => [index === 0 ? 9 : 3, index, index, 8, ofNode(name).length, 0]),
    edges: 'edges' in overrides ? overrides.edges : names.flatMap(name => ofNode(name).flatMap(({type = 'property', to}) => [edgeTypes.indexOf(type), 0, names.indexOf(to) * fields.length])),
    strings: names,
  });
};

const retained = (json: string) => {
  const visited: string[] = [];
  forEachRetainedHeapNode(json, ({className}, type) => visited.push(`${type} ${className}`));
  return visited;
};

describe('Heap snapshot helpers', () => {
  it('should visit the nodes reachable from the root, cycles included, with their type', () => {
    expect(retained(graph(['root', 'Cart', 'Row', 'Garbage'], [
      {from: 'root', to: 'Cart'}, {from: 'Cart', to: 'Row'}, {from: 'Row', to: 'Cart'}, {from: 'Garbage', to: 'Row'},
    ]))).toStrictEqual(['object Cart', 'object Row']);
  });

  it('should skip a node held only by weak edges or an allocation site and keep one that is also held otherwise', () => {
    const site = 'system / AllocationSite';

    expect(retained(graph(['root', site, 'WeakOnly', 'SiteOnly', 'WeakAndHeld', 'SiteAndHeld', 'BehindSite'], [
      {from: 'root', to: site},
      {from: 'root', to: 'WeakOnly', type: 'weak'},
      {from: 'root', to: 'WeakAndHeld', type: 'weak'},
      {from: 'root', to: 'WeakAndHeld'},
      {from: site, to: 'SiteOnly'},
      {from: site, to: 'SiteAndHeld'},
      {from: 'root', to: 'SiteAndHeld'},
      {from: 'SiteOnly', to: 'BehindSite'},
    ]))).toStrictEqual([`object ${site}`, 'object WeakAndHeld', 'object SiteAndHeld']);
  });

  it('should name the holder of a node that nothing else keeps alive', () => {
    const site = 'system / AllocationSite';
    const holders: Array<[string, unknown]> = [];
    forEachRetainedHeapNode(graph(['root', site, 'Cart', 'Row', 'HeldTwice', 'Shared', 'WeaklyShared', 'SiteShared', 'Garbage'], [
      {from: 'root', to: site},
      {from: 'root', to: 'Cart'},
      {from: 'Cart', to: 'Row'},
      {from: 'Cart', to: 'HeldTwice'},
      {from: 'Cart', to: 'HeldTwice', type: 'element'},
      {from: 'Cart', to: 'Shared'},
      {from: 'Row', to: 'Shared'},
      {from: 'Cart', to: 'WeaklyShared'},
      {from: 'Row', to: 'WeaklyShared', type: 'weak'},
      {from: 'Cart', to: 'SiteShared'},
      {from: site, to: 'SiteShared'},
      {from: 'Garbage', to: 'Row'},
    ]), ({className}, _, onlyHolder) => holders.push([className, onlyHolder]));

    const root = {className: '(synthetic)', type: 'synthetic'};
    const cart = {className: 'Cart', type: 'object'};
    expect(holders).toStrictEqual([
      [site, root], ['Cart', root], ['Row', cart], ['HeldTwice', cart], ['Shared', undefined], ['WeaklyShared', cart], ['SiteShared', cart],
    ]);
  });

  it('should follow a chain that is deeper than the call stack', () => {
    const names = Array.from({length: 20_000}, (_, index) => `n${index}`);
    const nodes = names.flatMap((_, index) => [3, index, index, 8, 1, 0]);
    // Every node holds the next one, the last one itself
    const edges = names.flatMap((_, index) => [2, 0, Math.min(index + 1, names.length - 1) * 6]);

    expect(retained(graph(names, [], {nodes, edges}))).toHaveLength(names.length);
  });

  it.each([
    ['no nodes', {nodes: [], edges: []}, 'no nodes'],
    ['missing edges', {edges: undefined}, 'missing edge data'],
    ['missing edge fields', {meta: {edge_fields: undefined}}, 'missing edge data'],
    ['missing edge types', {meta: {edge_types: undefined}}, 'missing edge data'],
    ['edge fields without to_node', {meta: {edge_fields: ['type', 'name_or_index']}}, 'missing edge data'],
    ['nodes without edge_count', {meta: {node_fields: ['type', 'name', 'id', 'self_size', 'count', 'detachedness']}}, 'missing edge data'],
    ['a truncated node', {nodes: [9, 0, 0, 8, 1, 0, 3, 1, 1, 8, 0]}, 'node list ends inside a node'],
    ['a truncated edge list', {edges: []}, 'edge list does not match the edge counts'],
    ['more edges than counted', {edges: [2, 0, 6, 2, 0, 6]}, 'edge list does not match the edge counts'],
    ['an invalid edge count', {nodes: [9, 0, 0, 8, 2, 0, 3, 1, 1, 8, -1, 0]}, 'invalid edge count'],
    ['an edge past the last node', {edges: [2, 0, 12]}, 'edge to an unknown node'],
    ['an edge into the middle of a node', {edges: [2, 0, 7]}, 'edge to an unknown node'],
    ['an edge before the first node', {edges: [2, 0, -6]}, 'edge to an unknown node'],
    ['an edge without a target', {edges: [2, 0, null]}, 'edge to an unknown node'],
  ])('should reject a graph with %s', (_, overrides, message) => {
    expect(() => retained(graph(['root', 'Cart'], [{from: 'root', to: 'Cart'}], overrides))).toThrow(message);
  });

  it('should read the nodes and skip synthetic ones', () => {
    const nodes: unknown[] = [];
    forEachHeapNode(before, node => nodes.push(node));

    expect(nodes).toStrictEqual([
      {
        id: 3, className: 'Window', selfSize: 100, detached: false,
      },
      {
        id: 5, className: 'Cart', selfSize: 40, detached: false,
      },
    ]);
    expect(heapSnapshotIds(before)).toStrictEqual(new Set([3, 5]));
  });

  it('should group the added objects by class and count detached DOM nodes', () => {
    expect(diffHeapSnapshots(heapSnapshotIds(before), after, 3)).toStrictEqual({
      addedObjects: 6,
      addedBytes: 328,
      detachedNodes: 2,
      topClasses: [
        {name: 'HTMLDivElement', count: 1, selfSize: 120},
        {name: 'Cart', count: 2, selfSize: 80},
        {name: 'Detached HTMLSpanElement', count: 1, selfSize: 80},
      ],
    });
  });

  it('should support snapshots without detachedness and name closures and strings by type', () => {
    const old = snapshot([[2, 0, 1, 16], [5, 4, 2, 32]], ['type', 'name', 'id', 'self_size']);

    expect(diffHeapSnapshots(new Set(), old).topClasses).toStrictEqual([
      {name: '(closure)', count: 1, selfSize: 32},
      {name: '(string)', count: 1, selfSize: 16},
    ]);
  });

  it.each([
    ['not json', 'not json', SyntaxError],
    ['missing meta', JSON.stringify({nodes: [], strings: []}), 'missing meta'],
    ['missing fields', JSON.stringify({snapshot: {meta: {node_fields: ['type'], node_types: [types]}}, nodes: [], strings: []}), 'missing node fields'],
    ['a truncated node', JSON.stringify({snapshot: {meta: {node_fields: ['type', 'name', 'id', 'self_size'], node_types: [types]}}, nodes: [2, 0, 1], strings: ['a']}), 'node list ends inside a node'],
  ])('should reject %s', (_, json, error) => {
    expect(() => heapSnapshotIds(json)).toThrow(error);
  });
});
