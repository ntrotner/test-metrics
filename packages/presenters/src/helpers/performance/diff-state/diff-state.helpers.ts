import {
  defaultSecretPattern,
  globToRegExp,
} from '@test-metrics/core';
import {
  maskedValue,
  pathSeparator,
  statefulRegExpFlags,
} from './diff-state.consts';
import {
  type StateChange,
  type StateDiff,
  type PathMask,
  type StateMaskOptions,
  type StateSnapshot,
} from './diff-state.interfaces';

/**
 * Orders paths by UTF-16 code unit, independent of the locale
 */
function compareByCodeUnit(left: string, right: string): number {
  if (left < right) {
    return -1;
  }

  return left > right ? 1 : 0;
}

/**
 * Builds a record sorted by key, through `Object.fromEntries` so a `__proto__` path stays an own key
 */
function sortedRecord<Value>(entries: Array<[string, Value]>): Record<string, Value> {
  return Object.fromEntries(entries.toSorted(([left], [right]) => compareByCodeUnit(left, right)));
}

/**
 * Secret pattern of the options without the flags that make it stateful, or undefined when it is off
 */
function compileSecretPattern(secretPattern: RegExp | false | undefined): RegExp | undefined {
  if (secretPattern === false) {
    return undefined;
  }

  const pattern = secretPattern ?? defaultSecretPattern;
  return new RegExp(pattern.source, pattern.flags.replaceAll(statefulRegExpFlags, ''));
}

/**
 * Value of a path after its masks: the first matching explicit mask, else the secret mask of a matching segment
 */
function maskValue(path: string, value: string, masks: {explicit: readonly PathMask[]; secret: RegExp | undefined}): string {
  const placeholder = masks.explicit.find(mask => mask.pattern.test(path))?.placeholder;
  if (placeholder !== undefined) {
    return placeholder;
  }

  const {secret} = masks;
  const isSecret = secret !== undefined && path.split(pathSeparator).some(segment => secret.test(segment));
  return isSecret ? maskedValue : value;
}

/**
 * Drops the ignored paths of a state, then replaces the values of the masked paths and of the secrets
 *
 * Shared by the comparison and the baseline write, so no masked value reaches the disk
 *
 * @param snapshot - Flattened state, left unchanged
 * @param options - Globs of the paths to drop and to mask, and the secret pattern of path segments
 * @returns A new state sorted by path
 */
export function maskState(snapshot: StateSnapshot, options: StateMaskOptions): StateSnapshot {
  const ignored = (options.ignorePaths ?? []).map(pattern => globToRegExp(pattern));
  const masks = {
    explicit: Object.entries(options.maskPaths ?? {}).map(([pattern, placeholder]) => ({pattern: globToRegExp(pattern), placeholder})),
    secret: compileSecretPattern(options.secretPattern),
  };
  const kept = Object.entries(snapshot)
    .filter(([path]) => !ignored.some(pattern => pattern.test(path)))
    .map(([path, value]): [string, string] => [path, maskValue(path, value, masks)]);

  return sortedRecord(kept);
}

/**
 * Compares the current state with the baseline path by path
 *
 * @param baselineState - State the run is compared against
 * @param currentState - State of the current run
 * @param options - Paths ignored, then masked on both sides before they are compared
 * @returns Paths only in the current state as added, only in the baseline as removed, and those with another value as changed
 */
export function diffState(baselineState: StateSnapshot, currentState: StateSnapshot, options: StateMaskOptions = {}): StateDiff {
  const baseline = maskState(baselineState, options);
  const current = maskState(currentState, options);
  const added: Array<[string, string]> = [];
  const changed: Array<[string, StateChange]> = [];
  for (const [path, after] of Object.entries(current)) {
    const before = Object.hasOwn(baseline, path) ? baseline[path] : undefined;
    if (before === undefined) {
      added.push([path, after]);
    } else if (before !== after) {
      changed.push([path, {before, after}]);
    }
  }

  const removed = Object.entries(baseline).filter(([path]) => !Object.hasOwn(current, path));

  return {
    added: sortedRecord(added),
    removed: sortedRecord(removed),
    changed: sortedRecord(changed),
  };
}

/**
 * Tells whether a comparison found no added, removed or changed path
 *
 * @param diff - Result of `diffState`
 * @returns True when the state matches its baseline
 */
export function isEmptyStateDiff(diff: StateDiff): boolean {
  return Object.keys(diff.added).length === 0
    && Object.keys(diff.removed).length === 0
    && Object.keys(diff.changed).length === 0;
}
