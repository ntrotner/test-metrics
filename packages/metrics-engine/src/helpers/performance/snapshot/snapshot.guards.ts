import {
  type Snapshot,
} from '@test-metrics/core';
import {
  maxSnapshotDepth,
  reservedSnapshotKeys,
} from './snapshot.consts';

function isJsonLeaf(value: unknown): value is Snapshot {
  return value === null || typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function isArray(value: unknown): value is unknown[] {
  return Array.isArray(value);
}

function isJsonAt(value: unknown, depth: number): value is Snapshot {
  if (isJsonLeaf(value)) {
    return true;
  }

  if (depth >= maxSnapshotDepth) {
    return false;
  }

  if (isArray(value)) {
    return [...value].every(entry => isJsonAt(entry, depth + 1));
  }

  return isPlainObject(value) && Object.entries(value).every(([key, entry]) => !reservedSnapshotKeys.has(key) && isJsonAt(entry, depth + 1));
}

/**
 * Whether a value survives `JSON.stringify` and `JSON.parse` unchanged, so it can travel as a snapshot.
 * Shared references are fine; a cycle fails like any nesting deeper than `maxSnapshotDepth`.
 *
 * @param value what an observer recorded, still untrusted
 */
export function isJsonValue(value: unknown): value is Snapshot {
  return isJsonAt(value, 0);
}
