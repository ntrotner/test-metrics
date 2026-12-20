import {
  percentile,
  medianFraction,
  millisecondsPerSecond,
} from '@test-metrics/core';
import {
  classifyMetric,
} from '../classify-metric';
import {
  type MetricKind,
  type MetricSummary,
} from '../../../comparison/comparison.interfaces';
import {
  type Observation,
  type Point,
  type WeightedValue,
} from './summarize-metric.interfaces';

/**
 * Estimate the value at a point in time from the surrounding observations.
 * Outside the observed range the closest observation is used, so nothing is extrapolated.
 *
 * @param points ordered observations
 * @param time point in time
 * @param kind kind of metric
 */
function valueAt(points: Point[], time: number, kind: MetricKind): number {
  const [first] = points;
  const last = points.at(-1);
  if (first === undefined || last === undefined) {
    throw new RangeError('A value can only be estimated from at least one observation');
  }

  if (time <= first.time) {
    return first.value;
  }

  const nextIndex = points.findIndex(point => point.time > time);
  const previous = points[nextIndex - 1];
  const next = points[nextIndex];
  if (previous === undefined || next === undefined) {
    return last.value;
  }

  // A counter reset in between can't be interpolated
  if (kind === 'cumulative' && next.value < previous.value) {
    return previous.value;
  }

  return previous.value + ((next.value - previous.value) * (time - previous.time) / (next.time - previous.time));
}

/**
 * Growth of a counter, which tolerates resets of the counter
 *
 * @param values ordered values of a counter
 */
function computeGrowth(values: number[]): number {
  let growth = 0;
  for (const [index, current] of values.entries()) {
    const previous = values[index - 1];
    if (previous !== undefined) {
      const difference = current - previous;
      growth += difference >= 0 ? difference : current;
    }
  }

  return growth;
}

/**
 * Time weighted mean, which is independent of the amount of observations
 *
 * @param points ordered observations
 */
function computeTimeWeightedMean(points: Point[]): number {
  const [first] = points;
  const last = points.at(-1);
  const totalTime = first !== undefined && last !== undefined ? last.time - first.time : 0;
  if (totalTime <= 0) {
    return points.reduce((sum, point) => sum + point.value, 0) / points.length;
  }

  let area = 0;
  for (const [index, current] of points.entries()) {
    const previous = points[index - 1];
    if (previous !== undefined) {
      area += (current.time - previous.time) * (previous.value + current.value) / 2;
    }
  }

  return area / totalTime;
}

/**
 * Percentile of weighted values, e.g. weighted by the time they were observed for
 *
 * @param samples values with their weight
 * @param fraction between 0 and 1
 */
function weightedPercentile(samples: WeightedValue[], fraction: number): number {
  const totalWeight = samples.reduce((sum, sample) => sum + sample.weight, 0);
  if (totalWeight <= 0) {
    return percentile(samples.map(sample => sample.value), fraction);
  }

  const sorted = samples.toSorted((a, b) => a.value - b.value);
  let cumulativeWeight = 0;
  for (const sample of sorted) {
    cumulativeWeight += sample.weight;
    if (cumulativeWeight >= fraction * totalWeight) {
      return sample.value;
    }
  }

  return sorted.at(-1)?.value ?? Number.NaN;
}

/**
 * Observations of a target within the time window, between the values estimated at its boundaries
 *
 * @param points ordered observations of the target
 * @param timeWindow start and end of the test or step
 * @param kind kind of metric
 * @returns undefined if the target was observed neither within nor around the window
 */
function windowOf(points: Point[], timeWindow: {start: number; end: number}, kind: MetricKind): {window: Point[]; observations: number} | undefined {
  const {start, end} = timeWindow;
  const [first] = points;
  const last = points.at(-1);
  if (first === undefined || last === undefined) {
    return undefined;
  }

  const inside = points.filter(point => point.time >= start && point.time <= end);
  const surrounds = first.time < start && last.time > end;
  if (inside.length === 0 && !surrounds) {
    return undefined;
  }

  const window = [
    {time: start, value: valueAt(points, start, kind)},
    ...inside,
    {time: end, value: valueAt(points, end, kind)},
  ];
  return {window, observations: inside.length > 0 ? inside.length : window.length};
}

/**
 * Values of a gauge with the time each one was observed for
 *
 * @param window observations within the time window, boundaries included
 */
function weightedValuesOf(window: Point[]): WeightedValue[] {
  // Each value counts for half the time to its neighbours, the boundaries only towards the inside
  return window.map((point, index) => {
    const next = window[index + 1] ?? point;
    const previous = window[index - 1] ?? point;
    return {value: point.value, weight: (next.time - previous.time) / 2};
  });
}

/**
 * Condense a metric within the time window of a test or step.
 * The boundaries are estimated from the surrounding observations and gauges are weighted by time,
 * so the result doesn't depend on how many samples were taken within the window.
 *
 * @param metricName decides whether the metric is a counter or a gauge
 * @param pointsPerTarget observations of the metric for each target
 * @param metricWindow time window of the entity and the percentile of its lower band
 */
export function summarizeMetric(metricName: string, pointsPerTarget: Point[][], metricWindow: {start: number; end: number; bandPercentile: number}): MetricSummary | undefined {
  const {start, end, bandPercentile} = metricWindow;
  const kind = classifyMetric(metricName);
  const samples: WeightedValue[] = [];
  let value = 0;
  let observations = 0;

  for (const points of pointsPerTarget) {
    const target = windowOf(points, metricWindow, kind);
    if (target === undefined) {
      continue;
    }

    observations += target.observations;
    if (kind === 'cumulative') {
      value += computeGrowth(target.window.map(point => point.value));
      continue;
    }

    value += computeTimeWeightedMean(target.window);
    samples.push(...weightedValuesOf(target.window));
  }

  if (observations === 0) {
    return undefined;
  }

  const duration = end - start;
  // The growth of a counter has no spread within the entity
  const band = kind === 'cumulative'
    ? {lower: value, median: value, upper: value}
    : {
      lower: weightedPercentile(samples, bandPercentile),
      median: weightedPercentile(samples, medianFraction),
      upper: weightedPercentile(samples, 1 - bandPercentile),
    };

  return {
    kind,
    value,
    rate: kind === 'cumulative' && duration > 0 ? value / (duration / millisecondsPerSecond) : undefined,
    ...band,
    observations,
  };
}

/**
 * Condense metrics that are measured once for the whole test or step, like the CPU profile.
 * They only come from the own observations, as neighboring steps measure their own totals.
 *
 * @param observations observations of an entity
 */
export function summarizeTotals(observations: Observation[]): Record<string, MetricSummary> {
  // Latest value per target, summed across targets
  const latest = new Map<string, Map<string, Point>>();
  for (const observation of observations) {
    for (const [metricName, value] of Object.entries(observation.metric)) {
      if (typeof value !== 'number' || Number.isNaN(value) || classifyMetric(metricName) !== 'total') {
        continue;
      }

      const perTarget = latest.get(metricName) ?? new Map<string, Point>();
      if ((perTarget.get(observation.target)?.time ?? Number.NEGATIVE_INFINITY) <= observation.time) {
        perTarget.set(observation.target, {time: observation.time, value});
      }

      latest.set(metricName, perTarget);
    }
  }

  const totals: Record<string, MetricSummary> = {};
  for (const [metricName, perTarget] of latest) {
    const value = [...perTarget.values()].reduce((sum, point) => sum + point.value, 0);
    totals[metricName] = {
      kind: 'total', value, lower: value, upper: value, median: value, observations: perTarget.size,
    };
  }

  return totals;
}
