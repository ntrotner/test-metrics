import {
  isSnapshotMap,
  reservedSnapshotKeys,
} from '@test-metrics/core';
import {
  runRecordVersion,
} from './comparison.consts';
import {
  type EntitySummary,
  type LongAnimationFrameScript,
  type RunRecord,
} from './comparison.interfaces';

/**
 * Whether a parsed entry of `loafTopScripts` is a script with its source and duration
 *
 * @param script parsed entry
 */
export function isLongAnimationFrameScript(script: unknown): script is LongAnimationFrameScript {
  return typeof script === 'object' && script !== null && 'sourceURL' in script && 'duration' in script
    && typeof script.sourceURL === 'string' && typeof script.duration === 'number';
}

/**
 * Whether a value is a plain object, not null and no array
 *
 * @param value parsed value
 */
export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Whether parsed snapshots of an entity are the snapshots of each target, checked again as a run record from disk is
 * untrusted: no reserved target, and every snapshot as the recorder accepts it
 *
 * @param value parsed snapshots
 */
function isSnapshotsPerTarget(value: unknown): value is NonNullable<EntitySummary['snapshots']> {
  return isObject(value) && Object.entries(value).every(([target, snapshots]) => !reservedSnapshotKeys.has(target) && isSnapshotMap(snapshots));
}

/**
 * Whether a parsed value is a test or step of a compact record
 *
 * @param value parsed value
 */
function isEntitySummary(value: unknown): value is EntitySummary {
  return isObject(value) && typeof value['key'] === 'string' && typeof value['testName'] === 'string' && isObject(value['metrics'])
    && (value['finalMetrics'] === undefined || (isObject(value['finalMetrics']) && Object.values(value['finalMetrics']).every(values => Array.isArray(values))))
    && (value['snapshots'] === undefined || isSnapshotsPerTarget(value['snapshots']));
}

/**
 * Whether a parsed value is a compact run record of the supported version
 *
 * @param value parsed value
 */
export function isRunRecord(value: unknown): value is RunRecord {
  return isObject(value) && value['version'] === runRecordVersion && typeof value['id'] === 'string' && typeof value['file'] === 'string'
    && typeof value['startedAt'] === 'number' && (value['conditions'] === undefined || typeof value['conditions'] === 'string')
    && isObject(value['entities']) && Object.values(value['entities']).every(entity => isEntitySummary(entity));
}
