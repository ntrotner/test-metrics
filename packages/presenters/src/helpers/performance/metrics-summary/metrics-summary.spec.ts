import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  type TimelineDataPoint,
} from '../../../timeline-data';
import {
  availableMetricsOf,
  computeMetricsSummary,
} from '.';

const point = (name: string, timestamp: number, values: Record<string, number>): TimelineDataPoint => ({
  name, execution: name, timestamp, labels: Object.keys(values), values: Object.values(values),
});

const timeline = [
  point('checkout', 20, {nodes: 30, heap: 5}),
  point('checkout', 10, {nodes: 10}),
  point('login', 0, {requests: 1}),
];

describe('Metrics summary', () => {
  it('should list the metrics of a test, sorted by name', () => {
    expect(availableMetricsOf(timeline, 'checkout')).toStrictEqual(['heap', 'nodes']);
    expect(availableMetricsOf(timeline, 'unknown')).toStrictEqual([]);
  });

  it('should summarize every metric of a test by minimum, maximum, average and count', () => {
    expect([...computeMetricsSummary(timeline, 'checkout')]).toStrictEqual([
      ['heap', {
        min: 5, max: 5, avg: 5, count: 1,
      }],
      ['nodes', {
        min: 10, max: 30, avg: 20, count: 2,
      }],
    ]);
  });

  it('should summarize an unknown test as empty', () => {
    expect(computeMetricsSummary(timeline, 'unknown').size).toBe(0);
  });
});
