/* eslint-disable @typescript-eslint/naming-convention -- mirrors the CDP client and the heap snapshot format */
import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  ChromiumCDPFixture,
} from '../../../browsers/chromium/chromium.client.fixture';
import {
  diffHeapSnapshots,
  forEachHeapNode,
  heapSnapshotIds,
  takeHeapSnapshot,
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

describe('Heap snapshot helpers', () => {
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

  it('should take concurrent snapshots of a target one after another, as their chunks share one event', async () => {
    const listeners = new Set<(event: {chunk: string}) => void>();
    const client = new ChromiumCDPFixture();
    client.HeapProfiler.addHeapSnapshotChunk.mockImplementation((listener: (event: {chunk: string}) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    });
    // Each snapshot streams its chunks in two parts, with the other snapshot running in between
    const stream = async (name: string) => {
      for (const listener of listeners) {
        listener({chunk: `${name}-a|`});
      }

      await new Promise(setImmediate);
      for (const listener of listeners) {
        listener({chunk: `${name}-b`});
      }
    };

    client.HeapProfiler.takeHeapSnapshot
      .mockImplementationOnce(async () => {
        await stream('first');
        throw new Error('Target closed');
      })
      .mockImplementationOnce(async () => {
        await stream('second');
        return {};
      });

    const [first, second] = await Promise.allSettled([takeHeapSnapshot(client.client), takeHeapSnapshot(client.client)]);

    expect(first.status).toBe('rejected');
    expect(second).toStrictEqual({status: 'fulfilled', value: 'second-a|second-b'});
  });
});
