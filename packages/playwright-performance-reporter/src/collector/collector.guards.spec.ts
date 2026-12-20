import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  isApiMethod,
} from './collector.guards';

describe('Collector guards', () => {
  describe('isApiMethod', () => {
    it.each(['fetch', 'get', 'post', 'put', 'patch', 'delete', 'head'])('should accept %s', property => {
      expect(isApiMethod(property)).toBe(true);
    });

    it.each([
      ['dispose', 'dispose'],
      ['storageState', 'storageState'],
      ['a symbol', Symbol('fetch')],
    ])('should reject %s', (_, property) => {
      expect(isApiMethod(property)).toBe(false);
    });
  });
});
