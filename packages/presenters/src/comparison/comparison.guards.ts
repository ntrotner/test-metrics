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
 * Whether a value is a plain object, not null and no array
 *
 * @param value parsed value
 */
export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Whether a parsed value is a test or step of a compact record
 *
 * @param value parsed value
 */
function isEntitySummary(value: unknown): value is EntitySummary {
  return isObject(value) && typeof value['key'] === 'string' && typeof value['testName'] === 'string' && isObject(value['metrics'])
    && (value['finalMetrics'] === undefined || (isObject(value['finalMetrics']) && Object.values(value['finalMetrics']).every(values => Array.isArray(values))));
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
