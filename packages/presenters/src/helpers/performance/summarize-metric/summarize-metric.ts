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
  if (time <= points[0].time) {
    return points[0].value;
  }

  const nextIndex = points.findIndex(point => point.time > time);
  if (nextIndex === -1) {
    const [last] = points.slice(-1);
    return last.value;
  }

  const previous = points[nextIndex - 1];
  const next = points[nextIndex];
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
  for (let index = 1; index < values.length; index++) {
    const difference = values[index] - values[index - 1];
    growth += difference >= 0 ? difference : values[index];
  }

  return growth;
}

/**
 * Time weighted mean, which is independent of the amount of observations
 *
 * @param points ordered observations
 */
function computeTimeWeightedMean(points: Point[]): number {
  const [last] = points.slice(-1);
  const totalTime = last.time - points[0].time;
  if (totalTime <= 0) {
    return points.reduce((sum, point) => sum + point.value, 0) / points.length;
  }

  let area = 0;
  for (let index = 1; index < points.length; index++) {
    const previous = points[index - 1];
    const current = points[index];
    area += (current.time - previous.time) * (previous.value + current.value) / 2;
  }

  return area / totalTime;
}

/**
 * Percentile of weighted values, e.g. weighted by the time they were observed for
 *
 * @param values list of numbers
 * @param weights weight of each value
 * @param fraction between 0 and 1
 */
function weightedPercentile(values: number[], weights: number[], fraction: number): number {
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
  if (totalWeight <= 0) {
    return percentile(values, fraction);
  }

  const order = [...values.keys()].toSorted((a, b) => values[a] - values[b]);
  let cumulativeWeight = 0;
  for (const index of order) {
    cumulativeWeight += weights[index];
    if (cumulativeWeight >= fraction * totalWeight) {
      return values[index];
    }
  }

  const [lastIndex] = order.slice(-1);
  return values[lastIndex];
}

/**
 * Condense a metric within the time window of a test or step.
 * The boundaries are estimated from the surrounding observations and gauges are weighted by time,
 * so the result doesn't depend on how many samples were taken within the window.
 *
 * @param metricName name of the metric
 * @param pointsPerTarget observations of the metric for each target
 * @param metricWindow time window of the entity
 * @param bandPercentile percentile of the lower band
 */
export function summarizeMetric(metricName: string, pointsPerTarget: Point[][], metricWindow: {start: number; end: number}, bandPercentile: number): MetricSummary | undefined {
  const {start, end} = metricWindow;
  const kind = classifyMetric(metricName);
  const values: number[] = [];
  const weights: number[] = [];
  let value = 0;
  let observations = 0;

  for (const points of pointsPerTarget) {
    const inside = points.filter(point => point.time >= start && point.time <= end);
    const [last] = points.slice(-1);
    const surrounds = points[0].time < start && last.time > end;
    if (inside.length === 0 && !surrounds) {
      continue;
    }

    const window = [
      {time: start, value: valueAt(points, start, kind)},
      ...inside,
      {time: end, value: valueAt(points, end, kind)},
    ];
    observations += inside.length > 0 ? inside.length : window.length;
    if (kind === 'cumulative') {
      value += computeGrowth(window.map(point => point.value));
      continue;
    }

    value += computeTimeWeightedMean(window);
    for (const [index, point] of window.entries()) {
      values.push(point.value);
      weights.push((window[Math.min(index + 1, window.length - 1)].time - window[Math.max(index - 1, 0)].time) / 2);
    }
  }

  if (observations === 0) {
    return undefined;
  }

  const duration = end - start;
  // The growth of a counter has no spread within the entity
  const band = kind === 'cumulative'
    ? {lower: value, median: value, upper: value}
    : {
      lower: weightedPercentile(values, weights, bandPercentile),
      median: weightedPercentile(values, weights, medianFraction),
      upper: weightedPercentile(values, weights, 1 - bandPercentile),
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
