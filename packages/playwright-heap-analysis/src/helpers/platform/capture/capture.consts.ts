/**
 * Only the owner may read a snapshot, as it holds all data of the page
 */
export const snapshotFileMode = 0o600;

export const chunkEvent = 'HeapProfiler.addHeapSnapshotChunk';
