import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  isObject,
} from '.';

describe('isObject', () => {
  it('accepts objects with and without keys', () => {
    expect([{}, {key: 'value'}, Object.create(null)].map(value => isObject(value))).toStrictEqual([true, true, true]);
  });

  it('rejects null, arrays and primitives', () => {
    expect([null, undefined, [], 'object', 1, true].map(value => isObject(value))).toStrictEqual([false, false, false, false, false, false]);
  });
});
