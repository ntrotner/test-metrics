import {
  test as base,
} from '@playwright/test';
import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  isExtensionOf,
} from './with-performance.guards';

describe('withPerformance guards', () => {
  describe('isExtensionOf', () => {
    it('should accept a test type created by extend', () => {
      const extended = base.extend<{value: number}>({value: 1});

      expect(isExtensionOf(extended, extended)).toBe(true);
    });

    it('should reject a test type without extend or step', () => {
      // @ts-expect-error -- not a test type, the guard must reject it
      expect(isExtensionOf({extend: 'no'}, base)).toBe(false);
    });
  });
});
