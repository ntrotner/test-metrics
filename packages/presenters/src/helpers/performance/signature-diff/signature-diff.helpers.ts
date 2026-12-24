import {
  type SignatureMetric,
  signatureMetrics,
  splitSequence,
} from '@test-metrics/core';
import {
  type Observation,
} from '../summarize-metric';
import {
  emptySignatureDiff,
  maxListedEntries,
} from './signature-diff.consts';
import {
  type SignatureChange,
  type SignatureDiff,
  type SignatureDivergence,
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
 * First entry that differs between two sequences, as order matters; undefined if they are equal
 *
 * @param baseline sequence of the baseline
 * @param recent sequence of the recent runs
 */
export function findFirstDivergence(baseline: readonly string[], recent: readonly string[]): SignatureDivergence | undefined {
  const longer = baseline.length > recent.length ? baseline : recent;
  const index = longer.findIndex((_, position) => baseline[position] !== recent[position]);
  return index === -1
    ? undefined
    : {
      index, baseline: baseline[index], recent: recent[index], baselineLength: baseline.length, recentLength: recent.length,
    };
}

/**
 * Compares the sequences of two signatures, and their payload digests only if the sequences are equal and both have one,
 * as a digest of another sequence differs anyway. Of hashed sequences, only whether they differ is known.
 *
 * @param baseline sequence and digest the recent runs are compared against
 * @param recent sequence and digest of the recent runs
 * @param metric tells whether the sequence is a hash whose entries are in a file
 */
export function diffSignature(baseline: SignatureValues, recent: SignatureValues, metric: SignatureMetric = {}): SignatureDiff {
  if (metric.file !== undefined) {
    return {...emptySignatureDiff, changes: baseline.sequence === recent.sequence ? [] : ['sequenceChanged']};
  }

  const diff = diffSequences(splitSequence(baseline.sequence), splitSequence(recent.sequence));
  if (baseline.sequence === recent.sequence && baseline.digest !== undefined && recent.digest !== undefined && baseline.digest !== recent.digest) {
    return {...diff, changes: ['payloadChanged']};
  }

  return diff;
}

/**
 * Latest string value of every signature metric in the observations of a test or step, with the digest and the file of
 * the same observation, as those of an earlier one belong to another sequence.
 * Of observations at the same time, the one recorded last wins, as the stop follows the sampling.
 *
 * @param observations of a test or step in the order they were recorded
 */
export function summarizeSignatures(observations: readonly Observation[]): Record<string, string> | undefined {
  const signatures: Record<string, string> = {};
  for (const [sequence, {digest, file}] of signatureMetrics) {
    const latest = observations
      .filter(({metric}) => typeof metric[sequence] === 'string')
      .toSorted((a, b) => a.time - b.time)
      .at(-1)?.metric;
    for (const metricName of [sequence, digest, file]) {
      const value = metricName === undefined ? undefined : latest?.[metricName];
      if (metricName !== undefined && typeof value === 'string') {
        signatures[metricName] = value;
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
 * The most frequent sequence of a signature metric, with the most frequent digest and the latest file of the summaries
 * with that sequence
 *
 * @param summaries `EntitySummary.signatures` of a test or step across runs or repeats, oldest first
 * @param sequenceMetric name of the signature metric
 * @param metric names of its digest and file metrics
 */
export function pickSignature(
  summaries: ReadonlyArray<Record<string, string> | undefined>,
  sequenceMetric: string,
  metric: SignatureMetric,
): SignatureValues | undefined {
  const sequence = pickBaselineSignature(summaries.map(summary => summary?.[sequenceMetric]).filter(value => value !== undefined));
  if (sequence === undefined) {
    return undefined;
  }

  const matching = summaries.filter(summary => summary?.[sequenceMetric] === sequence);
  const valuesOf = (metricName: string | undefined) => (metricName === undefined ? [] : matching.map(summary => summary?.[metricName]).filter(value => value !== undefined));
  return {sequence, digest: pickBaselineSignature(valuesOf(metric.digest)), file: valuesOf(metric.file).at(-1)};
}
