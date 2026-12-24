import type CDP from 'chrome-remote-interface';

/**
 * Take a heap snapshot of a target
 *
 * @param client client of the target
 * @returns the `.heapsnapshot` JSON
 */
export async function takeHeapSnapshot(client: CDP.Client): Promise<string> {
  // Chunks of concurrent snapshots of a target can't be told apart, e.g. of the stop of a step and the start of the next
  const previous = runningSnapshots.get(client) ?? Promise.resolve();
  const snapshot = (async () => {
    try {
      await previous;
    } catch {
      // A failed snapshot doesn't affect the next one
    }

    return captureHeapSnapshot(client);
  })();
  runningSnapshots.set(client, snapshot);
  return snapshot;
}

/**
 * Latest requested snapshot per target
 */
const runningSnapshots = new WeakMap<CDP.Client, Promise<string>>();

/**
 * Collect the chunks of a heap snapshot
 *
 * @param client client of the target
 */
async function captureHeapSnapshot(client: CDP.Client): Promise<string> {
  const chunks: string[] = [];
  const unsubscribe = client.HeapProfiler.addHeapSnapshotChunk(event => {
    chunks.push(event.chunk);
  });

  try {
    // Chunks are sent before the command returns
    await client.HeapProfiler.takeHeapSnapshot({reportProgress: false, captureNumericValue: false});
  } finally {
    unsubscribe();
  }

  return chunks.join('');
}
