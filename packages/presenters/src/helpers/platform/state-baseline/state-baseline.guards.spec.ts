/* eslint-disable @typescript-eslint/naming-convention -- the paths are the dotted keys of a flattened state */
import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  isStateBaseline,
} from './state-baseline.guards';

describe('isStateBaseline', () => {
  it('accepts a baseline of version 1 with string leaves', () => {
    expect(isStateBaseline({version: 1, entries: {'chromium > test :: step': {'flags.beta': 'true'}, empty: {}}})).toBe(true);
  });

  it('rejects values that are no object', () => {
    expect([null, 'baseline', 1, [], undefined].map(value => isStateBaseline(value))).toStrictEqual([false, false, false, false, false]);
  });

  it('rejects another version', () => {
    expect([2, '1', undefined].map(version => isStateBaseline({version, entries: {}}))).toStrictEqual([false, false, false]);
  });

  it('rejects entries that are an array or no object', () => {
    expect([[], null, 'entries'].map(entries => isStateBaseline({version: 1, entries}))).toStrictEqual([false, false, false]);
  });

  it('rejects a numeric leaf, a null entry and an array entry', () => {
    expect([
      {key: {path: 1}},
      {key: null},
      {key: ['value']},
    ].map(entries => isStateBaseline({version: 1, entries}))).toStrictEqual([false, false, false]);
  });

  it('rejects prototype pollution keys in entries and paths', () => {
    const parsed = [
      '{"version":1,"entries":{"__proto__":{"path":"value"}}}',
      '{"version":1,"entries":{"key":{"__proto__":"value"}}}',
      '{"version":1,"entries":{"constructor":{}}}',
      '{"version":1,"entries":{"key":{"prototype":"value"}}}',
      '{"version":1,"entries":{},"__proto__":{}}',
    ].map((json): unknown => JSON.parse(json));
    expect(parsed.map(value => isStateBaseline(value))).toStrictEqual([false, false, false, false, false]);
  });
});
