import {
  type TargetMetric,
} from '@test-metrics/core';

/**
 * Single metric value at a point in time
 */
export type Observation = {
  time: number;
  target: string;
  metric: TargetMetric['metric'];
};

/**
 * Metric value at a point in time
 */
export type Point = {time: number; value: number};

/**
 * Value of a gauge with the time it was observed for
 */
export type WeightedValue = {value: number; weight: number};
