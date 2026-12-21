import {
  type Metric,
  globToRegExp,
  joinSequence,
  md5,
} from '@test-metrics/core';
import {
  digestFieldSeparator,
  maxTypeLength,
  storeActionsCountMetric,
  storeActionsDroppedMetric,
  storeActionsPayloadDigestMetric,
  storeActionsSequenceMetric,
  storeActionsTypeCountPrefix,
  unsafeActionTypeCharacters,
} from './store-actions-summary.consts';
import {
  type RecordedStoreAction,
  type StoreActionTypeCounts,
  type StoreActionsSummaryOptions,
} from './store-actions-summary.interfaces';

/**
 * Turns the actions a store sent during a test or step into bounded metrics: the count in total and per type,
 * the ordered types, each cut at `maxTypeLength`, as `storeActions:sequence`, an md5 digest over types and payloads as `storeActions:payloadDigest`,
 * and the actions left out by `maxActions` or `maxTypes` as `storeActions:dropped`
 *
 * @param actions in the order the page recorded them
 * @param options bounds, ignored types and whether to digest the payloads
 */
export function summarizeStoreActions(actions: readonly RecordedStoreAction[], options: StoreActionsSummaryOptions): Metric {
  const ignored = options.ignoreTypes.map(pattern => globToRegExp(pattern));
  const kept = actions
    .filter(action => !ignored.some(pattern => pattern.test(action.type)))
    .map(action => ({type: action.type.replaceAll(unsafeActionTypeCharacters, '_').slice(0, maxTypeLength), payload: action.payload}));
  const sequence = kept.slice(0, options.maxActions);
  const {counts, dropped} = countTypes(kept.map(action => action.type), options);

  return {
    [storeActionsCountMetric]: kept.length,
    ...counts,
    [storeActionsSequenceMetric]: joinSequence(sequence.map(action => action.type)),
    ...(options.payload === 'hash' ? {[storeActionsPayloadDigestMetric]: digestActions(sequence)} : {}),
    [storeActionsDroppedMetric]: dropped,
  };
}

/**
 * Counts the first `maxTypes` distinct types, and the actions beyond `maxActions` or of a type beyond `maxTypes` once
 */
function countTypes(types: readonly string[], options: StoreActionsSummaryOptions): StoreActionTypeCounts {
  const counts = new Map<string, number>();
  let dropped = 0;
  for (const [index, type] of types.entries()) {
    const counted = counts.has(type) || counts.size < options.maxTypes;
    if (counted) {
      counts.set(type, (counts.get(type) ?? 0) + 1);
    }

    if (!counted || index >= options.maxActions) {
      dropped++;
    }
  }

  return {
    counts: Object.fromEntries([...counts].map(([type, count]) => [`${storeActionsTypeCountPrefix}${type}`, count])),
    dropped,
  };
}

/**
 * Digests the types and payloads in order, so a reordered action or a changed payload changes the digest
 */
function digestActions(actions: readonly RecordedStoreAction[]): string {
  return md5(actions.map(action => `${action.type}${digestFieldSeparator}${action.payload ?? ''}`).join(digestFieldSeparator));
}
