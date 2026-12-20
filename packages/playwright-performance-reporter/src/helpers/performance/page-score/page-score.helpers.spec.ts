import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  scorePages,
} from '.';

describe('scorePages', () => {
  const page = (metric: Record<string, number>) => ({
    id: 'page-1', type: 'page', url: 'https://example.com', metric,
  });

  it('should score a page from the metrics of all its observers', () => {
    expect(scorePages([
      page({largestContentfulPaint: 4000, firstContentfulPaint: 3000, cumulativeLayoutShift: 0.25}),
      page({totalBlockingTime: 600}),
    ], {device: 'mobile'})).toStrictEqual([
      {
        id: 'page-1', type: 'page', url: 'https://example.com', metric: {performanceScore: 50, performanceScoreMissing: 'speedIndex'},
      },
    ]);
  });

  it('should skip targets that are no page and pages without enough inputs', () => {
    expect(scorePages([{id: 'worker', type: 'worker', metric: {largestContentfulPaint: 1}}, page({largestContentfulPaint: 1000})], undefined)).toStrictEqual([]);
  });

  it('should not score when scoring is disabled', () => {
    expect(scorePages([page({largestContentfulPaint: 1000, totalBlockingTime: 0})], false)).toStrictEqual([]);
  });
});
