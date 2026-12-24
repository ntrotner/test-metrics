import {
  type SignatureChange,
  type SignatureDivergence,
} from '../helpers/performance/signature-diff/signature-diff.interfaces';
import {
  endOfLogLabel,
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
 * The first divergent entry, numbered from 1, with the number of added and removed entries
 *
 * @param divergence first entry where the sequences differ
 * @param comparison verdict it belongs to
 */
function describeDivergence(divergence: SignatureDivergence, comparison: Pick<SignatureComparison, 'changes' | 'addedCount' | 'removedCount'>): string {
  const {index, baseline = endOfLogLabel, recent = endOfLogLabel} = divergence;
  const extent = comparison.changes.includes('reordered') ? 'reordered' : `+${comparison.addedCount}, -${comparison.removedCount}`;
  return `event ${index + 1} differs, baseline ${baseline}, current ${recent} (${extent})`;
}

/**
 * Text of one change of a signature
 *
 * @param change kind of the change
 * @param comparison verdict it belongs to
 */
function describeChange(change: SignatureChange, comparison: Omit<SignatureComparison, 'entityKey' | 'entityName'>): string {
  switch (change) {
    case 'added': {
      return describeEntries(change, comparison.added, comparison.addedCount);
    }

    case 'removed': {
      return describeEntries(change, comparison.removed, comparison.removedCount);
    }

    case 'reordered': {
      return 'reordered';
    }

    case 'payloadChanged': {
      return 'payload changed';
    }

    case 'sequenceChanged': {
      return 'sequence changed, its entries could not be compared';
    }
  }
}

/**
 * One line verdict of a signature metric of a test or step for the reports, e.g. `Store actions: added loadUser (+1)`.
 * It holds the action types or the first divergent event, never a payload or its digest, and is not escaped yet.
 *
 * @param comparison verdict of the signature metric
 */
export function describeSignatureChange(comparison: Omit<SignatureComparison, 'entityKey' | 'entityName'>): string {
  const label = signatureLabels.get(comparison.metric) ?? comparison.metric;
  if (comparison.status !== 'changed') {
    return `${label}: ${comparison.status}`;
  }

  const details = comparison.firstDivergence === undefined
    ? comparison.changes.map(change => describeChange(change, comparison))
    : [describeDivergence(comparison.firstDivergence, comparison)];
  return `${label}: ${details.join(', ')}`;
}
