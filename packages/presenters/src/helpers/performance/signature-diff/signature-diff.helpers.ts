import {
  signatureMetrics,
  splitSequence,
} from '@test-metrics/core';
import {
  type Observation,
} from '../summarize-metric';
import {
  type SignatureComparison,
} from '../../../comparison/comparison.interfaces';
import {
  maxListedEntries,
  signatureLabels,
} from './signature-diff.consts';
import {
  type SignatureChange,
  type SignatureDiff,
  type SignatureValues,
} from './signature-diff.interfaces';

/**
 * Entries of a sequence beyond how often the other sequence holds them, in their order
 *
 * @param entries sequence to take the surplus of
 * @param other sequence whose entries are subtracted once each
 */
function surplusOf(entries: readonly string[], other: readonly string[]): string[] {
  const remaining = new Map<string, number>();
  for (const entry of other) {
    remaining.set(entry, (remaining.get(entry) ?? 0) + 1);
  }

  const surplus: string[] = [];
  for (const entry of entries) {
    const left = remaining.get(entry) ?? 0;
    if (left > 0) {
      remaining.set(entry, left - 1);
    } else {
      surplus.push(entry);
    }
  }

  return surplus;
}

/**
 * Compares two sequences as multisets: entries only one of them holds are added or removed,
 * the same entries in another order are reordered
 *
 * @param baseline sequence of the baseline
 * @param recent sequence of the recent runs
 */
export function diffSequences(baseline: readonly string[], recent: readonly string[]): SignatureDiff {
  const added = surplusOf(recent, baseline);
  const removed = surplusOf(baseline, recent);
  const changes: SignatureChange[] = [];
  if (added.length > 0) {
    changes.push('added');
  }

  if (removed.length > 0) {
    changes.push('removed');
  }

  if (changes.length === 0 && baseline.some((entry, index) => entry !== recent[index])) {
    changes.push('reordered');
  }

  return {
    changes,
    added: added.slice(0, maxListedEntries),
    addedCount: added.length,
    removed: removed.slice(0, maxListedEntries),
    removedCount: removed.length,
  };
}

/**
 * Compares the sequences of two signatures, and their payload digests only if the sequences are equal and both have one,
 * as a digest of another sequence differs anyway
 *
 * @param baseline sequence and digest the recent runs are compared against
 * @param recent sequence and digest of the recent runs
 */
export function diffSignature(baseline: SignatureValues, recent: SignatureValues): SignatureDiff {
  const diff = diffSequences(splitSequence(baseline.sequence), splitSequence(recent.sequence));
  if (baseline.sequence === recent.sequence && baseline.digest !== undefined && recent.digest !== undefined && baseline.digest !== recent.digest) {
    return {...diff, changes: ['payloadChanged']};
  }

  return diff;
}

/**
 * Latest string value of every signature metric and its digest in the observations of a test or step.
 * Of observations at the same time, the one recorded last wins, as the stop follows the sampling.
 *
 * @param observations of a test or step in the order they were recorded
 */
export function summarizeSignatures(observations: readonly Observation[]): Record<string, string> | undefined {
  const metricNames = [...signatureMetrics].flatMap(([sequence, {digest}]) => (digest === undefined ? [sequence] : [sequence, digest]));
  const signatures: Record<string, string> = {};
  const times = new Map<string, number>();
  for (const {time, metric} of observations) {
    for (const metricName of metricNames) {
      const value = metric[metricName];
      if (typeof value === 'string' && time >= (times.get(metricName) ?? Number.NEGATIVE_INFINITY)) {
        signatures[metricName] = value;
        times.set(metricName, time);
      }
    }
  }

  return Object.keys(signatures).length > 0 ? signatures : undefined;
}

/**
 * The most frequent value of a signature metric across runs, the latest of equally frequent ones
 *
 * @param values of the runs, oldest first
 */
export function pickBaselineSignature(values: readonly string[]): string | undefined {
  const counts = new Map<string, number>();
  let picked: string | undefined;
  let pickedCount = 0;
  for (const value of values) {
    const count = (counts.get(value) ?? 0) + 1;
    counts.set(value, count);
    if (count >= pickedCount) {
      picked = value;
      pickedCount = count;
    }
  }

  return picked;
}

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
 * It holds the action types, never a payload or its digest.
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
