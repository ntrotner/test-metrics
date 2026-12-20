import {
  type HeapSnapshotJson,
} from './heap-snapshot.interfaces';

/**
 * Whether a parsed `.heapsnapshot` has the meta, nodes and strings a diff needs
 *
 * @param snapshot parsed heap snapshot
 */
export function isHeapSnapshotJson(snapshot: unknown): snapshot is HeapSnapshotJson {
  if (typeof snapshot !== 'object' || snapshot === null || !('nodes' in snapshot) || !('strings' in snapshot) || !('snapshot' in snapshot)) {
    return false;
  }

  const meta: unknown = typeof snapshot.snapshot === 'object' && snapshot.snapshot !== null && 'meta' in snapshot.snapshot ? snapshot.snapshot.meta : undefined;
  return typeof meta === 'object' && meta !== null && 'node_fields' in meta && 'node_types' in meta
    && Array.isArray(meta.node_fields) && Array.isArray(meta.node_types) && Array.isArray(meta.node_types[0])
    && Array.isArray(snapshot.nodes) && Array.isArray(snapshot.strings);
}
