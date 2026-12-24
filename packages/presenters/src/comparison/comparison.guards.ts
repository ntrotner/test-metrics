import {
  isSnapshotMap,
  reservedSnapshotKeys,
} from '@test-metrics/core';
import {
  isObject,
} from '../helpers/platform/plain-object';
import {
  runRecordVersion,
} from './comparison.consts';
import {
  type EntitySummary,
  type LongAnimationFrameScript,
  type RunRecord,
  type ShardPosition,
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
 * Whether parsed snapshots of an entity are the snapshots of each target, checked again as a run record from disk is
 * untrusted: no reserved target, and every snapshot as the recorder accepts it
 *
 * @param value parsed snapshots
 */
function isSnapshotsPerTarget(value: unknown): value is NonNullable<EntitySummary['snapshots']> {
  return isObject(value) && Object.entries(value).every(([target, snapshots]) => !reservedSnapshotKeys.has(target) && isSnapshotMap(snapshots));
}

/**
 * Whether the parsed `signatures` of an entity are absent or map every metric to a string
 *
 * @param signatures parsed value
 */
function isOptionalSignatures(signatures: unknown): signatures is Record<string, string> | undefined {
  return signatures === undefined || (isObject(signatures) && Object.values(signatures).every(value => typeof value === 'string'));
}

/**
 * Whether a parsed value is a test or step of a compact record
 *
 * @param value parsed value
 */
function isEntitySummary(value: unknown): value is EntitySummary {
  return isObject(value) && typeof value['key'] === 'string' && typeof value['testName'] === 'string' && isObject(value['metrics'])
    && (value['finalMetrics'] === undefined || (isObject(value['finalMetrics']) && Object.values(value['finalMetrics']).every(values => Array.isArray(values))))
    && isOptionalSignatures(value['signatures'])
    && (value['snapshots'] === undefined || isSnapshotsPerTarget(value['snapshots']));
}

/**
 * Whether a value is a one-based shard position whose current shard lies within its total
 *
 * @param value parsed value
 */
export function isShardPosition(value: unknown): value is ShardPosition {
  return isObject(value) && Number.isInteger(value['current']) && Number.isInteger(value['total'])
    && typeof value['current'] === 'number' && typeof value['total'] === 'number' && value['current'] >= 1 && value['current'] <= value['total'];
}

/**
 * Whether a parsed value is a compact run record of the supported version
 *
 * @param value parsed value
 */
export function isRunRecord(value: unknown): value is RunRecord {
  return isObject(value) && value['version'] === runRecordVersion && typeof value['id'] === 'string' && typeof value['file'] === 'string'
    && typeof value['startedAt'] === 'number' && (value['conditions'] === undefined || typeof value['conditions'] === 'string')
    && (value['shard'] === undefined || isShardPosition(value['shard'])) && (value['partial'] === undefined || value['partial'] === true)
    && isObject(value['entities']) && Object.values(value['entities']).every(entity => isEntitySummary(entity));
}
