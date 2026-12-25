import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  ChromiumCDPFixture,
} from '../../../browsers/chromium/chromium.client.fixture';
import {
  takeHeapSnapshot,
} from './heap-snapshot.helpers';

describe('Heap snapshot helpers', () => {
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
