import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  TestCaseFixture,
} from './test-case.helpers.fixture';
import {
  buildTestCaseIdentifier,
  buildTestPerformance,
} from '.';

describe('TestCase helpers', () => {
  describe('buildTestPerformance', () => {
    it('should return a default object', () => {
      const name = 'stepName';
      const result = buildTestPerformance(name);

      expect(result.name).toStrictEqual(name);
      expect(result.startMetrics.length).toStrictEqual(0);
      expect(result.stopMetrics.length).toStrictEqual(0);
    });
  });

  describe('buildTestCaseIdentifier', () => {
    it('should pass id and combine titlePath', () => {
      const input = new TestCaseFixture('123', ['some', 'path']);
      const result = buildTestCaseIdentifier(input);

      expect(result.id).toStrictEqual(input.id);
      expect(result.name).toStrictEqual('some > path');
    });

    it('should pass id and return empty string for empty titlePath', () => {
      const input = new TestCaseFixture('123', []);
      const result = buildTestCaseIdentifier(input);

      expect(result.id).toStrictEqual(input.id);
      expect(result.name).toStrictEqual('');
    });
  });
});

