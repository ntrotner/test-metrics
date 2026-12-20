import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  TestStepFixture,
} from './test-step.helpers.fixture';
import {
  buildTestStepIdentifier,
} from '.';

describe('TestStep helpers', () => {
  describe('buildTestStepIdentifier', () => {
    it('should combine titlePath and derive the id from it and the start time', () => {
      const input = new TestStepFixture('test.step', 'path', undefined, ['some', 'path']);
      const result = buildTestStepIdentifier(input);

      expect(result.id).toMatch(/^[\da-f]{32}$/);
      expect(result.name).toStrictEqual('some > path');
      expect(buildTestStepIdentifier(new TestStepFixture('test.step', 'path', undefined, ['some', 'path'])).id).toStrictEqual(result.id);
      input.startTime = new Date(1000);
      expect(buildTestStepIdentifier(input).id).not.toStrictEqual(result.id);
    });

    it('should return empty string for empty titlePath', () => {
      const result = buildTestStepIdentifier(new TestStepFixture('test.step', '', undefined, []));

      expect(result.id).toMatch(/^[\da-f]{32}$/);
      expect(result.name).toStrictEqual('');
    });
  });
});

