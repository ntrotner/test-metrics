import {
  runRecordVersion,
} from './comparison.consts';
import {
  type EntitySummary,
  type EventLogSummary,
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
 * Whether a parsed value is the event sequence of a test or step, with its signature and optionally its file and amount of events
 *
 * @param value parsed value
 */
function isEventLogSummary(value: unknown): value is EventLogSummary {
  return isObject(value) && typeof value['signature'] === 'string'
    && (value['file'] === undefined || typeof value['file'] === 'string')
    && (value['totalEvents'] === undefined || typeof value['totalEvents'] === 'number');
}

/**
 * Whether a parsed value is a test or step of a compact record. Records written before the eventLog observer have no event log.
 *
 * @param value parsed value
 */
function isEntitySummary(value: unknown): value is EntitySummary {
  return isObject(value) && typeof value['key'] === 'string' && typeof value['testName'] === 'string' && isObject(value['metrics'])
    && (value['finalMetrics'] === undefined || (isObject(value['finalMetrics']) && Object.values(value['finalMetrics']).every(values => Array.isArray(values))))
    && (value['eventLog'] === undefined || isEventLogSummary(value['eventLog']));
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
