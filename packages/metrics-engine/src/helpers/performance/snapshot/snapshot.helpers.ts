import {
  isJsonValue,
  Logger,
  reservedSnapshotKeys,
  type Snapshot,
  snapshotByteSize,
  type SnapshotOptions,
} from '@test-metrics/core';
import {
  defaultSnapshotOptions,
} from './snapshot.consts';
import {
  type CollectingSnapshotRecorder,
  type SnapshotCandidate,
  type SnapshotRecorderSettings,
} from './snapshot.interfaces';

function checkedCopy({name, value, maxBytes, target}: SnapshotCandidate): Snapshot | undefined {
  if (!isJsonValue(value)) {
    Logger.warning(`Snapshot "${name}" of target ${target} dropped: not a JSON value`);
    return undefined;
  }

  const byteSize = snapshotByteSize(value);
  if (byteSize > maxBytes) {
    Logger.warning(`Snapshot "${name}" of target ${target} dropped: ${byteSize} bytes exceed the limit of ${maxBytes}`);
    return undefined;
  }

  return structuredClone(value);
}

/**
 * Checks a recorded snapshot and returns a copy of it, or `undefined` with one warning when it is no JSON or larger
 * than `maxBytes`, its name is empty or reserved, or reading it throws (a getter, a revoked proxy), so a faulty
 * observer never throws into the measurement
 *
 * @param candidate the recorded name and value, the size limit and the target named in the warning
 */
export function acceptSnapshot(candidate: SnapshotCandidate): Snapshot | undefined {
  const {name, target} = candidate;
  if (name === '' || reservedSnapshotKeys.has(name)) {
    Logger.warning(`Snapshot "${name}" of target ${target} dropped: the name is empty or reserved`);
    return undefined;
  }

  try {
    return checkedCopy(candidate);
  } catch (error) {
    Logger.warning(`Snapshot "${name}" of target ${target} dropped: reading it failed`, String(error));
    return undefined;
  }
}

/**
 * Recorder of one hook call on one target: it keeps the last accepted value per name and checks nothing while
 * snapshots are disabled, so observers can always call it
 *
 * @param settings the snapshot options and the target named in warnings
 */
export function createSnapshotRecorder(settings: SnapshotRecorderSettings): CollectingSnapshotRecorder {
  const {options, target} = settings;
  const accepted = new Map<string, Snapshot>();
  return {
    recordSnapshot(name, value) {
      if (!options.enabled) {
        return;
      }

      const snapshot = acceptSnapshot({
        name, value, maxBytes: options.maxBytes, target,
      });
      if (snapshot !== undefined) {
        accepted.set(name, snapshot);
      }
    },
    collected() {
      return accepted.size === 0 ? undefined : Object.fromEntries(accepted);
    },
  };
}

/**
 * Completes the snapshot options of the user per key, so `{enabled: true}` keeps the default size limit
 *
 * @param snapshots the partial options of the user, or `undefined` for the defaults
 */
export function resolveSnapshotOptions(snapshots: Partial<SnapshotOptions> | undefined): SnapshotOptions {
  return {...defaultSnapshotOptions, ...snapshots};
}
