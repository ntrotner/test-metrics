import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  logNormalScore,
  performanceScore,
} from '.';

describe('Performance score', () => {
  it('should score the control points like Lighthouse', () => {
    const curve = {p10: 2500, median: 4000};

    expect(logNormalScore(curve, 4000)).toBeCloseTo(0.5, 5);
    expect(logNormalScore(curve, 2500)).toBeCloseTo(0.9, 5);
    expect(logNormalScore(curve, 0)).toBe(1);
    expect(logNormalScore(curve, 1000)).toBeGreaterThan(0.9);
    expect(logNormalScore(curve, 20_000)).toBeLessThan(0.05);
  });

  it('should weight the metrics and redistribute the missing Speed Index', () => {
    const atMedian = {
      firstContentfulPaint: 3000, largestContentfulPaint: 4000, totalBlockingTime: 600, cumulativeLayoutShift: 0.25,
    };

    const score = performanceScore(atMedian, 'mobile');
    expect(score).toMatchObject({score: 50, missing: ['speedIndex']});
    expect(Object.keys(score!.breakdown)).toStrictEqual(['firstContentfulPaint', 'largestContentfulPaint', 'totalBlockingTime', 'cumulativeLayoutShift']);
    for (const value of Object.values(score!.breakdown)) {
      expect(value).toBeCloseTo(0.5, 5);
    }

    // Same values are better on the slower mobile curves than on desktop
    expect(performanceScore(atMedian, 'desktop')!.score).toBeLessThan(50);
    expect(performanceScore({...atMedian, speedIndex: 5800}, 'mobile')!.missing).toStrictEqual([]);
  });

  it('should treat paints of 0 as not measured, but a blocking time of 0 as perfect', () => {
    const score = performanceScore({
      largestContentfulPaint: 1000, firstContentfulPaint: 0, totalBlockingTime: 0, cumulativeLayoutShift: 0,
    });

    expect(score).toMatchObject({
      score: 98, breakdown: {totalBlockingTime: 1, cumulativeLayoutShift: 1}, missing: ['firstContentfulPaint', 'speedIndex'],
    });
    expect(Object.keys(score!.breakdown)).toStrictEqual(['largestContentfulPaint', 'totalBlockingTime', 'cumulativeLayoutShift']);
    expect(score!.breakdown['largestContentfulPaint']).toBeCloseTo(0.95, 2);
  });

  it('should not score without a paint, e.g. right after a navigation', () => {
    expect(performanceScore({
      largestContentfulPaint: 0, firstContentfulPaint: 0, totalBlockingTime: 0, cumulativeLayoutShift: 0,
    })).toBeUndefined();
  });

  it('should need a minimum amount of inputs', () => {
    expect(performanceScore({largestContentfulPaint: 1000})).toBeUndefined();
    expect(performanceScore({largestContentfulPaint: 1000}, 'desktop', 1)?.score).toBe(95);
    expect(performanceScore({largestContentfulPaint: 'slow', totalBlockingTime: Number.NaN})).toBeUndefined();
  });
});
