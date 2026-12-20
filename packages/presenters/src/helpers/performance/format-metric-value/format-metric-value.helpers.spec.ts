
import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  formatMetricValue,
} from '.';

describe('formatMetricValue', () => {
  it.each([
    ['JSHeapUsedSize', 512, '0.5 kB'],
    ['largestContentfulPaint', 999.6, '1000 ms'],
    ['ScriptDuration', 0.271, '0.27 s'],
    ['cumulativeLayoutShift', 0.123_45, '0.123'],
    ['Nodes', 7951, '7951'],
    ['Nodes', 1.234, '1.23'],
    ['Nodes', undefined, '–'],
    ['Nodes', Number.NaN, '–'],
    ['Nodes', Number.POSITIVE_INFINITY, '–'],
    ['JSHeapUsedSize', 3 * 1024 * 1024, '3.0 MB'],
    ['JSHeapUsedSize', -2048, '-2.0 kB'],
    ['largestContentfulPaint', 1500, '1.50 s'],
    ['requestDuration:search', 249.5, '250 ms'],
    ['performanceScore', 0.9, '0.900'],
  ])('should format %s %s as %s', (metric, value, expected) => {
    expect(formatMetricValue(metric, value)).toBe(expected);
  });
});
