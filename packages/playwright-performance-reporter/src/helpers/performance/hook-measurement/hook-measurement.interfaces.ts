import {
  type HookOrder,
  type TargetMetric,
} from '@test-metrics/core';

/**
 * Metrics of the observers that started or stopped with a test or step, and when they were measured
 */
export type HookMeasurement = {
  hookOrder: Exclude<HookOrder, 'onSampling'>;
  metrics: TargetMetric[];

  /**
   * Time the last observer finished, in milliseconds since the epoch
   */
  end: number;

  /**
   * Time the observers took, in milliseconds
   */
  duration: number;
};
