/**
 * Device profile of the Lighthouse scoring curves
 */
export type ScoringDevice = 'mobile' | 'desktop';

/**
 * Metric of the performance score with its weight and the control points of its log-normal curve
 */
export type ScoringCurve = {
  metric: string;
  weight: number;

  /**
   * Value with a score of 0.9
   */
  p10: number;

  /**
   * Value with a score of 0.5
   */
  median: number;

  /**
   * Whether 0 means "not measured yet", e.g. a paint that did not happen
   */
  zeroIsMissing: boolean;
};

/**
 * Lighthouse-like performance score of measured metrics
 */
export type PerformanceScore = {
  /**
   * Score between 0 and 100
   */
  score: number;

  /**
   * Score between 0 and 1 per available metric
   */
  breakdown: Record<string, number>;

  /**
   * Metrics of the score that were not measured. Their weight is distributed over the measured ones.
   */
  missing: string[];
};
