import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  maxSnapshotDepth,
} from './snapshot.consts';
import {
  isJsonValue,
} from './snapshot.guards';

const nest = (levels: number): unknown => {
  let nested: unknown = 'leaf';
  for (let level = 0; level < levels; level++) {
    nested = [nested];
  }

  return nested;
};

const diamond = (levels: number): unknown => {
  let shared: unknown = 'leaf';
  for (let level = 0; level < levels; level++) {
    shared = {left: shared, right: shared};
  }

  return shared;
};

describe('isJsonValue', () => {
  it('should accept a nested object of arrays, strings, numbers, booleans and null', () => {
    expect(isJsonValue({cart: {items: [{id: 'a', count: 2, gift: false}], coupon: null}, total: 9.5})).toBe(true);
  });

  it.each([
    ['NaN', {ratio: Number.NaN}],
    ['Infinity', [Number.POSITIVE_INFINITY]],
  ])('should reject the non-finite number %s, which JSON turns into null', (_label, value) => {
    expect(isJsonValue(value)).toBe(false);
  });

  it.each([
    ['Map', {lookup: new Map([['a', 1]])}],
    ['Set', [new Set([1])]],
    ['Date', {at: new Date(0)}],
    ['class instance', {error: new Error('lost in JSON')}],
  ])('should reject a %s, which JSON does not keep', (_label, value) => {
    expect(isJsonValue(value)).toBe(false);
  });

  it.each([
    ['__proto__', '{"user": {"__proto__": {"admin": true}}}'],
    ['constructor', '{"constructor": {"prototype": {}}}'],
    ['prototype', '[{"prototype": 1}]'],
  ])('should reject an own %s key, which could pollute a prototype when merged', (_label, json) => {
    expect(isJsonValue(JSON.parse(json))).toBe(false);
  });

  it('should reject a cycle', () => {
    const state: Record<string, unknown> = {};
    for (const key of ['a', 'b', 'c', 'd']) {
      state[key] = state;
    }

    expect(isJsonValue(state)).toBe(false);
  });

  it('should reject an object that references itself twice without walking every path to the depth limit', () => {
    const state: Record<string, unknown> = {};
    state['x'] = state;
    state['y'] = state;

    expect(isJsonValue(state)).toBe(false);
  });

  it('should accept a diamond of 40 levels that shares each level twice, checking every object once', () => {
    expect(isJsonValue(diamond(40))).toBe(true);
  });

  it('should reject a shared object reached again deeper than its first check allowed', () => {
    const shared = nest(maxSnapshotDepth - 1);
    expect(isJsonValue({shallow: shared, deep: [shared]})).toBe(false);
  });

  it.each([
    ['null', null],
    ['top-level array', [1, 'two', true, null]],
    ['object without a prototype', Object.assign(Object.create(null), {count: 1})],
    ['shared reference', (() => {
      const shared = {id: 1};
      return {first: shared, second: [shared]};
    })()],
    ['nesting at the depth limit', nest(maxSnapshotDepth)],
  ])('should accept a %s', (_label, value) => {
    expect(isJsonValue(value)).toBe(true);
  });

  it.each([
    ['function', {onClick() {}}],
    ['bigint', {id: 1n}],
    ['symbol', [Symbol('id')]],
    ['undefined', undefined],
    ['nested undefined', {user: {name: undefined}}],
    // oxlint-disable-next-line eslint/no-sparse-arrays -- the hole is the input under test, JSON turns it into null
    ['sparse array', [1, , 3]],
    ['nesting over the depth limit', nest(maxSnapshotDepth + 1)],
  ])('should reject a %s', (_label, value) => {
    expect(isJsonValue(value)).toBe(false);
  });
});
