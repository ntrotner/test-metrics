import {
  percent,
} from '../../../types';
import {
  type ScoringDevice,
  type ScoringCurve,
  type PerformanceScore,
} from './performance-score.interfaces';
import {
  belowMedianScore,
  belowP10Score,
  erfCoefficients,
  medianScore,
  p10Score,
} from './performance-score.consts';

/**
 * Speed Index, which is part of the Lighthouse score, but not measured by an observer
 */
const speedIndexMetric = 'speedIndex';

/**
 * Weights and control points of Lighthouse 10 to 12
 * https://developer.chrome.com/docs/lighthouse/performance/performance-scoring
 */
const curves: Record<ScoringDevice, ScoringCurve[]> = {
  mobile: [
    {
      metric: 'firstContentfulPaint', weight: 0.1, p10: 1800, median: 3000, zeroIsMissing: true,
    },
    {
      metric: speedIndexMetric, weight: 0.1, p10: 3387, median: 5800, zeroIsMissing: true,
    },
    {
      metric: 'largestContentfulPaint', weight: 0.25, p10: 2500, median: 4000, zeroIsMissing: true,
    },
    {
      metric: 'totalBlockingTime', weight: 0.3, p10: 200, median: 600, zeroIsMissing: false,
    },
    {
      metric: 'cumulativeLayoutShift', weight: 0.25, p10: 0.1, median: 0.25, zeroIsMissing: false,
    },
  ],
  desktop: [
    {
      metric: 'firstContentfulPaint', weight: 0.1, p10: 934, median: 1600, zeroIsMissing: true,
    },
    {
      metric: speedIndexMetric, weight: 0.1, p10: 1311, median: 2300, zeroIsMissing: true,
    },
    {
      metric: 'largestContentfulPaint', weight: 0.25, p10: 1200, median: 2400, zeroIsMissing: true,
    },
    {
      metric: 'totalBlockingTime', weight: 0.3, p10: 150, median: 350, zeroIsMissing: false,
    },
    {
      metric: 'cumulativeLayoutShift', weight: 0.25, p10: 0.1, median: 0.25, zeroIsMissing: false,
    },
  ],
};

/**
 * Error function, approximated like Lighthouse (Abramowitz and Stegun 7.1.26)
 *
 * @param x input
 */
function erf(x: number): number {
  const sign = Math.sign(x);
  const absolute = Math.abs(x);
  const {p, a1, a2, a3, a4, a5} = erfCoefficients;
  const t = 1 / (1 + (p * absolute));
  const y = t * (a1 + (t * (a2 + (t * (a3 + (t * (a4 + (t * a5))))))));
  return sign * (1 - (y * Math.exp(-absolute * absolute)));
}

/**
 * Score of a value between 0 and 1 on a log-normal curve, like Lighthouse's `getLogNormalScore`:
 * the median scores 0.5, the p10 value 0.9
 *
 * @param curve control points
 * @param value measured value
 */
export function logNormalScore(curve: {p10: number; median: number}, value: number): number {
  if (value <= 0) {
    return 1;
  }

  const inverseErfcOneFifth = 0.906_193_802_436_823_2;
  const xLogRatio = Math.log(Math.max(Number.MIN_VALUE, value / curve.median));
  const p10LogRatio = -Math.log(Math.max(Number.MIN_VALUE, curve.p10 / curve.median));
  const complementaryPercentile = (1 - erf(xLogRatio * inverseErfcOneFifth / p10LogRatio)) / 2;

  // Keep the score within the band of its control points despite the approximation of erf
  if (value <= curve.p10) {
    return Math.max(p10Score, Math.min(1, complementaryPercentile));
  }

  if (value <= curve.median) {
    return Math.max(medianScore, Math.min(belowP10Score, complementaryPercentile));
  }

  return Math.max(0, Math.min(belowMedianScore, complementaryPercentile));
}

/**
 * Compute a Lighthouse-like performance score from Web Vitals and Total Blocking Time
 *
 * @param metrics measured metrics, e.g. of `webVitals` and `longTasks`
 * @param device scoring curves to use
 * @param minimumInputs amount of measured metrics needed for a score
 * @returns score, or undefined without a paint metric or with less inputs than required
 */
export function performanceScore(metrics: Record<string, unknown>, device: ScoringDevice = 'desktop', minimumInputs = 2): PerformanceScore | undefined {
  const breakdown: Record<string, number> = {};
  const missing: string[] = [];
  let weightedScore = 0;
  let totalWeight = 0;

  for (const curve of curves[device]) {
    const value = metrics[curve.metric];
    if (typeof value !== 'number' || !Number.isFinite(value) || (curve.zeroIsMissing && value === 0)) {
      missing.push(curve.metric);
      continue;
    }

    const score = logNormalScore(curve, value);
    breakdown[curve.metric] = score;
    weightedScore += score * curve.weight;
    totalWeight += curve.weight;
  }

  // Without a paint, e.g. right after a navigation, blocking time and layout shifts alone would score perfectly
  const hasPaint = 'largestContentfulPaint' in breakdown || 'firstContentfulPaint' in breakdown;
  if (!hasPaint || Object.keys(breakdown).length < minimumInputs) {
    return undefined;
  }

  return {score: Math.round(weightedScore / totalWeight * percent), breakdown, missing};
}
