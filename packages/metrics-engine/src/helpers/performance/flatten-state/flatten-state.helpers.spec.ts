/* eslint-disable @typescript-eslint/naming-convention -- the expected paths are the dotted keys flattenState returns */
import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  flattenState,
} from '.';

const limits = {maxPaths: 200, maxDepth: 8};

describe('Flatten state', () => {
  it('should turn leaves into strings joined by dots and arrays by index', () => {
    const state = {
      user: {
        name: 'Ada', age: 36, admin: true, banned: false, manager: null,
      },
      items: [{id: 1}, {id: 2}],
      size: 10n,
    };

    expect(flattenState(state, limits)).toStrictEqual({
      'user.name': 'Ada',
      'user.age': '36',
      'user.admin': 'true',
      'user.banned': 'false',
      'user.manager': 'null',
      'items.0.id': '1',
      'items.1.id': '2',
      size: '10',
    });
  });

  it('should skip undefined, functions and symbols', () => {
    const state = {
      missing: undefined,
      callback: () => 1,
      marker: Symbol('marker'),
      kept: 'yes',
    };

    expect(flattenState(state, limits)).toStrictEqual({kept: 'yes'});
  });

  it('should keep empty objects and arrays as their literal', () => {
    expect(flattenState({filters: {}, items: [], nested: {list: []}}, limits)).toStrictEqual({
      filters: '{}',
      items: '[]',
      'nested.list': '[]',
    });
  });

  it.each([
    ['a string', 'state'],
    ['a number', 1],
    ['null', null],
    ['undefined', undefined],
    ['an empty object', {}],
  ])('should yield no paths for %s as the root', (_case, state) => {
    expect(flattenState(state, limits)).toStrictEqual({});
  });

  it('should keep the first leaves in insertion order up to maxPaths', () => {
    const state = {a: 1, b: {c: 2, d: 3}, e: 4};

    expect(flattenState(state, {maxPaths: 3, maxDepth: 8})).toStrictEqual({a: '1', 'b.c': '2', 'b.d': '3'});
  });

  it('should drop containers deeper than maxDepth and keep what fits', () => {
    const state = {flag: true, user: {name: 'Ada', address: {city: 'London'}, tags: {}}};

    expect(flattenState(state, {maxPaths: 200, maxDepth: 2})).toStrictEqual({
      flag: 'true',
      'user.name': 'Ada',
      'user.tags': '{}',
    });
  });

  it.each([
    ['zero', 0],
    ['a negative number', -1],
    ['a fraction', 1.5],
    ['NaN', Number.NaN],
    ['infinity', Number.POSITIVE_INFINITY],
  ])('should fall back to the default caps for %s', (_case, cap) => {
    const wide = Object.fromEntries(Array.from({length: 250}, (_value, index) => [`key${index}`, index]));
    const deep = {l1: {l2: {l3: {l4: {l5: {l6: {l7: {l8: 'kept', l9: {l10: 'dropped'}}}}}}}}};

    expect({
      wide: Object.keys(flattenState(wide, {maxPaths: cap, maxDepth: cap})).length,
      deep: flattenState(deep, {maxPaths: cap, maxDepth: cap}),
    }).toStrictEqual({
      wide: 200,
      deep: {'l1.l2.l3.l4.l5.l6.l7.l8': 'kept'},
    });
  });

  it('should not follow a cycle back to a container on its path', () => {
    const user: Record<string, unknown> = {name: 'Ada'};
    user['self'] = user;
    const shared = {id: 1};

    expect(flattenState({user, first: shared, second: shared}, limits)).toStrictEqual({
      'user.name': 'Ada',
      'first.id': '1',
      'second.id': '1',
    });
  });

  it('should keep a __proto__ key as an own path', () => {
    const state: unknown = JSON.parse('{"__proto__": {"polluted": "yes"}}');

    expect({
      paths: Object.keys(flattenState(state, limits)),
      polluted: Object.hasOwn(Object.prototype, 'polluted'),
    }).toStrictEqual({paths: ['__proto__.polluted'], polluted: false});
  });
});
