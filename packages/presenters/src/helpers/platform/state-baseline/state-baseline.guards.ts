import {
  isObject,
} from '../../../comparison/comparison.guards';
import {
  type StateSnapshot,
} from '../../performance/diff-state/diff-state.interfaces';
import {
  prototypePollutionKeys,
  stateBaselineVersion,
} from './state-baseline.consts';
import {
  type FileSystemError,
  type StateBaseline,
} from './state-baseline.interfaces';

/**
 * Whether a parsed value is a plain object without a key that reaches a prototype
 *
 * @param value parsed value
 */
function isSafeRecord(value: unknown): value is Record<string, unknown> {
  return isObject(value) && Object.keys(value).every(key => !prototypePollutionKeys.has(key));
}

/**
 * Whether a parsed entry maps paths to string values only. A path may be named like a prototype key, as the state
 * writes it, so only the entry names and the file object reject them.
 *
 * @param entry parsed entry of the baseline
 */
function isStateSnapshot(entry: unknown): entry is StateSnapshot {
  return isObject(entry) && Object.values(entry).every(value => typeof value === 'string');
}

/**
 * Whether a parsed value is a baseline of the supported version, checked down to every leaf
 *
 * @param value parsed content of the baseline file
 */
export function isStateBaseline(value: unknown): value is StateBaseline {
  return isSafeRecord(value) && value['version'] === stateBaselineVersion && isSafeRecord(value['entries'])
    && Object.values(value['entries']).every(entry => isStateSnapshot(entry));
}

/**
 * Whether a caught value is a file system error that carries its code
 *
 * @param error caught value
 */
export function isFileSystemError(error: unknown): error is FileSystemError {
  return error instanceof Error && 'code' in error && typeof error.code === 'string';
}
