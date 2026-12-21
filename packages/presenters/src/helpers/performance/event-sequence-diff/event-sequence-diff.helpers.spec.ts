import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  type EventLogEntry,
} from '@test-metrics/core';
import {
  describeSequenceDiff,
  diffEventSequences,
} from '.';

const navigation: EventLogEntry = {kind: 'navigation', text: 'https://example.com/'};
const request: EventLogEntry = {kind: 'request', text: 'GET https://example.com/api'};

describe('event sequence diff', () => {
  it('reports no divergence for equal sequences', () => {
    expect(diffEventSequences([navigation, request], [navigation, request])).toBeUndefined();
  });

  it('reports the first swapped event with both sides', () => {
    expect(diffEventSequences([navigation, request], [request, navigation])).toStrictEqual({
      index: 0, baseline: navigation, current: request, baselineLength: 2, currentLength: 2,
    });
  });

  it('reports the first extra event when the current log extends the baseline', () => {
    expect(diffEventSequences([navigation], [navigation, request])).toStrictEqual({
      index: 1, current: request, baselineLength: 1, currentLength: 2,
    });
  });

  it('reports the first missing event when the current log stops early', () => {
    expect(diffEventSequences([navigation, request], [navigation])).toStrictEqual({
      index: 1, baseline: request, baselineLength: 2, currentLength: 1,
    });
  });

  it('reports the first event when one log is empty', () => {
    expect([diffEventSequences([], [request]), diffEventSequences([], [])]).toStrictEqual([
      {
        index: 0, current: request, baselineLength: 0, currentLength: 1,
      },
      undefined,
    ]);
  });

  it('tells entries of another kind with the same text apart', () => {
    expect(diffEventSequences([{kind: 'console', text: 'x'}], [{kind: 'error', text: 'x'}])?.index).toBe(0);
  });

  it('describes both events of a divergence in one line', () => {
    expect(describeSequenceDiff({
      index: 0, baseline: navigation, current: request, baselineLength: 2, currentLength: 2,
    })).toBe('Event 1 differs: baseline navigation "https://example.com/", current request "GET https://example.com/api"');
  });

  it('describes a side that has ended as the end of the log', () => {
    expect(describeSequenceDiff({
      index: 1, baseline: request, baselineLength: 2, currentLength: 1,
    })).toBe('Event 2 differs: baseline request "GET https://example.com/api", current (end of log)');
  });
});
