/* eslint-disable @typescript-eslint/naming-convention -- the test data uses the CDP metric names */
import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  type EntitySummary,
  type MetricSummary,
} from '../../../comparison/comparison.interfaces';
import {
  mergeRepeats,
} from '.';

/**
 * Metric summary of a total or of the duration, where every band equals the value
 */
function flat(kind: MetricSummary['kind'], value: number, observations: number): MetricSummary {
  return {
    kind, value, lower: value, upper: value, median: value, observations,
  };
}

/**
 * Entity of a run with only the fields that matter for merging repeats
 */
function entity(key: string, testName: string, fields: Partial<EntitySummary>): EntitySummary {
  return {
    key, kind: 'test', testId: key, testName, order: 0, duration: 0, metrics: {}, ...fields,
  };
}

describe('Merge repeats', () => {
  describe('mergeRepeats', () => {
    it('should merge the repeats into the first repeat by the median and band across the repeats', () => {
      const entities = {
        a: entity('a', 'login', {duration: 100, metrics: {TaskDuration: {...flat('cumulative', 100, 2), rate: 1}}, finalMetrics: {lcp: [1]}}),
        b: entity('b', 'login', {duration: 300, metrics: {TaskDuration: {...flat('cumulative', 300, 3), rate: 3}}, finalMetrics: {lcp: [2, 3]}}),
        c: entity('c', 'login', {duration: 200, metrics: {TaskDuration: {...flat('cumulative', 200, 4), rate: 2}}}),
        single: entity('single', 'logout', {duration: 7}),
        other: entity('other', 'login', {duration: 9}),
      };

      const merged = mergeRepeats(entities, new Map([['a', 1], ['b', 0], ['c', 2], ['single', 0]]), 0.05);

      // Sorted 100/200/300: p5 at index 0.1 = 110, p95 at index 1.9 = 290
      expect(merged).toStrictEqual({
        b: {
          ...entities.b,
          duration: 200,
          metrics: {
            TaskDuration: {
              kind: 'cumulative', value: 200, rate: 2, lower: 110, upper: 290, median: 200, observations: 9,
            },
          },
          finalMetrics: {lcp: [1, 2, 3]},
        },
        single: entities.single,
        other: entities.other,
      });
      expect(entities).toHaveProperty('a');
    });

    it('should leave out the rate and final values the repeats do not have', () => {
      const merged = mergeRepeats({
        a: entity('a', 'login', {metrics: {JSHeapUsedSize: flat('gauge', 10, 1)}}),
        b: entity('b', 'login', {metrics: {JSHeapUsedSize: flat('gauge', 20, 1)}}),
      }, new Map([['a', 0], ['b', 1]]), 0.05);

      expect(merged['a']?.metrics['JSHeapUsedSize']).toStrictEqual({
        kind: 'gauge', value: 15, rate: undefined, lower: 10.5, upper: 19.5, median: 15, observations: 2,
      });
      expect(merged['a']?.metrics['JSHeapUsedSize']?.rate).toBeUndefined();
      expect(merged['a']).not.toHaveProperty('finalMetrics');
    });

    it('should keep the most frequent signature of the repeats, the latest repeat on a tie', () => {
      const merged = mergeRepeats({
        a: entity('a', 'login', {signatures: {'storeActions:sequence': 'x', 'storeActions:payloadDigest': 'first'}}),
        b: entity('b', 'login', {signatures: {'storeActions:sequence': 'y', 'storeActions:payloadDigest': 'second'}}),
        c: entity('c', 'login', {signatures: {'storeActions:sequence': 'y'}}),
        d: entity('d', 'logout', {}),
        e: entity('e', 'logout', {}),
      }, new Map([['a', 0], ['c', 2], ['b', 1], ['d', 0], ['e', 1]]), 0.05);

      expect(merged['a']?.signatures).toStrictEqual({'storeActions:sequence': 'y', 'storeActions:payloadDigest': 'second'});
      expect(merged['d']).not.toHaveProperty('signatures');
    });

    it('should keep the event log file of the repeats with the most frequent signature', () => {
      const merged = mergeRepeats({
        a: entity('a', 'login', {signatures: {eventLogSignature: 'x', eventLogFile: '1.json'}}),
        b: entity('b', 'login', {signatures: {eventLogSignature: 'x', eventLogFile: '2.json'}}),
        c: entity('c', 'login', {signatures: {eventLogSignature: 'y', eventLogFile: '3.json'}}),
      }, new Map([['a', 0], ['b', 1], ['c', 2]]), 0.05);

      expect(merged['a']?.signatures).toStrictEqual({eventLogSignature: 'x', eventLogFile: '2.json'});
    });

    it('should keep the snapshots of the first repeat', () => {
      const merged = mergeRepeats({
        a: entity('a', 'login', {snapshots: {page: {cart: {items: 2}}}}),
        b: entity('b', 'login', {snapshots: {page: {cart: {items: 1}}, worker: {queue: []}}}),
        c: entity('c', 'login', {}),
      }, new Map([['a', 1], ['b', 0], ['c', 2]]), 0.05);

      expect(Object.fromEntries(Object.entries(merged).map(([key, value]) => [key, value.snapshots]))).toStrictEqual({
        b: {page: {cart: {items: 1}}, worker: {queue: []}},
      });
    });
  });
});
