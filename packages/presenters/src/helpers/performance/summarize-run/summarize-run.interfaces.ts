import {
  type Snapshot,
} from '@test-metrics/core';
import {
  type Observation,
  type Point,
} from '../summarize-metric';

/**
 * All chunks of a test or step merged together
 */
export type RawEntity = {
  caseId: string;
  stepId: string;
  name: string;
  start: number | undefined;
  end: number | undefined;
  firstSeen: number;
  observations: Observation[];

  /**
   * Numeric values of the final measurements, one per target and execution
   */
  finalMetrics: Record<string, number[]>;

  /**
   * Latest snapshot per target and name with the time it was measured at, in maps as names come from observers
   * and may match members of Object.prototype
   */
  snapshots: Map<string, Map<string, TimedSnapshot>>;
};

/**
 * When a measurement was taken: its time, and its phase within the chunk for measurements of the same time
 */
export type MeasurementMoment = {time: number; phase: number};

/**
 * Snapshot with the moment of the measurement that recorded it
 */
export type TimedSnapshot = MeasurementMoment & {value: Snapshot};

/**
 * Observations of every numeric metric per target across the whole run
 */
export type Timelines = Map<string, Map<string, Point[]>>;

/**
 * Where a run comes from and how to summarize it
 */
export type RunSummarySettings = {
  /**
   * Name of the compact record of the run in the history
   */
  file: string;

  /**
   * Percentile of the lower band
   */
  bandPercentile: number;

  /**
   * Start of the run without measurements
   */
  fallbackStartedAt: number;
};
