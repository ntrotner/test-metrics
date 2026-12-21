import {
  type Snapshot,
  type SnapshotMap,
} from '../../../types';
import {
  maxSnapshotDepth,
  reservedSnapshotKeys,
} from './snapshot.consts';
import {
  type SnapshotWalk,
} from './snapshot.interfaces';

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

function isJsonContainer(value: unknown, depth: number, walk: SnapshotWalk): value is Snapshot {
  if (isArray(value)) {
    return [...value].every(entry => isJsonAt(entry, depth, walk));
  }

  return isPlainObject(value) && Object.entries(value).every(([key, entry]) => !reservedSnapshotKeys.has(key) && isJsonAt(entry, depth, walk));
}

function isJsonAt(value: unknown, depth: number, walk: SnapshotWalk): value is Snapshot {
  if (isJsonLeaf(value)) {
    return true;
  }

  if (typeof value !== 'object' || depth >= maxSnapshotDepth || walk.ancestors.has(value)) {
    return false;
  }

  if ((walk.passedDepths.get(value) ?? -1) >= depth) {
    return true;
  }

  walk.ancestors.add(value);
  const passed = isJsonContainer(value, depth + 1, walk);
  walk.ancestors.delete(value);
  if (passed) {
    walk.passedDepths.set(value, depth);
  }

  return passed;
}

/**
 * Whether a value survives `JSON.stringify` and `JSON.parse` unchanged, so it can travel as a snapshot.
 * A shared reference is walked again only when reached deeper than before, so the cost stays linear in the size of the
 * value times `maxSnapshotDepth`; a cycle fails at its first repeat, and so does nesting deeper than `maxSnapshotDepth`.
 * A throwing getter or a revoked proxy throws out of it.
 *
 * @param value what an observer recorded, still untrusted
 */
export function isJsonValue(value: unknown): value is Snapshot {
  return isJsonAt(value, 0, {ancestors: new Set(), passedDepths: new WeakMap()});
}

/**
 * Whether a value is the snapshots of one target: a plain object whose names are neither empty nor reserved and whose
 * values pass `isJsonValue`, as the recorder accepts them; a run record read from disk is checked with it again
 *
 * @param value snapshots of one target, still untrusted
 */
export function isSnapshotMap(value: unknown): value is SnapshotMap {
  return isPlainObject(value)
    && Object.entries(value).every(([name, snapshot]) => name !== '' && !reservedSnapshotKeys.has(name) && isJsonValue(snapshot));
}
