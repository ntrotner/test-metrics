import {
  signatureLabels,
} from './comparison.consts';
import {
  type SignatureComparison,
} from './comparison.interfaces';

/**
 * Listed entries of a change, with an ellipsis if more were counted than listed, and the signed count
 *
 * @param verb what happened to the entries
 * @param entries listed entries
 * @param count number of all entries, listed or not
 */
function describeEntries(verb: string, entries: readonly string[], count: number): string {
  const listed = count > entries.length ? [...entries, '…'] : entries;
  return `${verb} ${listed.join(', ')} (${verb === 'added' ? '+' : '-'}${count})`;
}

/**
 * One line verdict of a signature metric of a test or step for the reports, e.g. `Store actions: added loadUser (+1)`.
 * It holds the action types, never a payload or its digest, and is not escaped yet.
 *
 * @param comparison verdict of the signature metric
 */
export function describeSignatureChange(comparison: Omit<SignatureComparison, 'entityKey' | 'entityName'>): string {
  const label = signatureLabels.get(comparison.metric) ?? comparison.metric;
  if (comparison.status !== 'changed') {
    return `${label}: ${comparison.status}`;
  }

  const details = comparison.changes.map(change => {
    if (change === 'added') {
      return describeEntries(change, comparison.added, comparison.addedCount);
    }

    if (change === 'removed') {
      return describeEntries(change, comparison.removed, comparison.removedCount);
    }

    return change === 'reordered' ? 'reordered' : 'payload changed';
  });
  return `${label}: ${details.join(', ')}`;
}
