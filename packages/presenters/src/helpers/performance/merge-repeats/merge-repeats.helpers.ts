import {
  median,
  percentile,
  signatureMetrics,
} from '@test-metrics/core';
import {
  type EntitySummary,
  type MetricSummary,
} from '../../../comparison/comparison.interfaces';
import {
  pickSignature,
} from '../signature-diff';

/**
 * Group the entities of repeated tests by the name of the test and the step
 *
 * @param entities entities of a run
 * @param repeats repeat index per test id
 */
function groupRepeats(entities: Record<string, EntitySummary>, repeats: Map<string, number>): EntitySummary[][] {
  const groups = new Map<string, EntitySummary[]>();
  for (const entity of Object.values(entities).filter(candidate => repeats.has(candidate.testId))) {
    const key = [entity.testName, entity.kind, entity.stepName ?? '', entity.occurrence ?? 0].join('|');
    groups.set(key, [...(groups.get(key) ?? []), entity]);
  }

  return [...groups.values()];
}

/**
 * Condense every metric of the repeats to the median, with the band across the repeats
 *
 * @param group entities of the same test or step across the repeats
 * @param bandPercentile percentile of the lower band
 */
function mergeRepeatMetrics(group: EntitySummary[], bandPercentile: number): Record<string, MetricSummary> {
  const metrics: Record<string, MetricSummary> = {};
  for (const metricName of new Set(group.flatMap(entity => Object.keys(entity.metrics)))) {
    const summaries = group.map(entity => entity.metrics[metricName]).filter(summary => summary !== undefined);
    const [firstSummary] = summaries;
    if (firstSummary === undefined) {
      continue;
    }

    const values = summaries.map(summary => summary.value);
    const rates = summaries.map(summary => summary.rate).filter(rate => rate !== undefined);
    metrics[metricName] = {
      kind: firstSummary.kind,
      value: median(values),
      rate: rates.length > 0 ? median(rates) : undefined,
      lower: percentile(values, bandPercentile),
      upper: percentile(values, 1 - bandPercentile),
      median: median(values),
      observations: summaries.reduce((total, summary) => total + summary.observations, 0),
    };
  }

  return metrics;
}

/**
 * Every final value of the repeats
 *
 * @param group entities of the same test or step across the repeats
 */
function mergeRepeatFinalMetrics(group: EntitySummary[]): Record<string, number[]> {
  const finalMetrics: Record<string, number[]> = {};
  for (const [metricName, values] of group.flatMap(entity => Object.entries(entity.finalMetrics ?? {}))) {
    finalMetrics[metricName] = [...(finalMetrics[metricName] ?? []), ...values];
  }

  return finalMetrics;
}

/**
 * The most frequent sequence of every signature metric across the repeats, the latest repeat on a tie, with the digest
 * and the file of the repeats with that sequence
 *
 * @param sorted entities of the same test or step, ordered by their repeat index
 */
function mergeRepeatSignatures(sorted: EntitySummary[]): Record<string, string> {
  const signatures: Record<string, string> = {};
  for (const [metricName, metric] of signatureMetrics) {
    const picked = pickSignature(sorted.map(entity => entity.signatures), metricName, metric);
    for (const [name, value] of [[metricName, picked?.sequence], [metric.digest, picked?.digest], [metric.file, picked?.file]]) {
      if (name !== undefined && value !== undefined) {
        signatures[name] = value;
      }
    }
  }

  return signatures;
}

/**
 * Merge the repeats of a test, e.g. with `repeatEach`, into the entities of its first repeat.
 * Every repeat has its own test id, so they are matched by the name of the test and the step.
 * A metric is condensed to the median across the repeats, with the band across the repeats.
 *
 * @param entities entities of a run
 * @param repeats repeat index per test id
 * @param bandPercentile percentile of the lower band
 */
export function mergeRepeats(entities: Record<string, EntitySummary>, repeats: Map<string, number>, bandPercentile: number): Record<string, EntitySummary> {
  const merged = {...entities};
  for (const group of groupRepeats(entities, repeats).filter(candidate => candidate.length >= 2)) {
    const sorted = [...group].toSorted((a, b) => (repeats.get(a.testId) ?? 0) - (repeats.get(b.testId) ?? 0));
    const [first, ...others] = sorted;
    if (first === undefined) {
      continue;
    }

    const finalMetrics = mergeRepeatFinalMetrics(group);
    const signatures = mergeRepeatSignatures(sorted);
    merged[first.key] = {
      ...first,
      duration: median(group.map(entity => entity.duration)),
      metrics: mergeRepeatMetrics(group, bandPercentile),
      ...(Object.keys(finalMetrics).length > 0 ? {finalMetrics} : {}),
      ...(Object.keys(signatures).length > 0 ? {signatures} : {}),
    };
    for (const other of others) {
      // eslint-disable-next-line @typescript-eslint/no-dynamic-delete -- drops the merged repeats from the record keyed by test case
      delete merged[other.key];
    }
  }

  return merged;
}
