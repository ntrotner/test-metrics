import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  md5,
} from '@test-metrics/core';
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

    it('should derive a distinct id per occurrence and keep the id of a step without one', () => {
      const markStep = (occurrence?: number) => Object.assign(new TestStepFixture('test.step', 'mark', undefined, ['test', 'mark']), {mark: true, occurrence});
      const [first, second, withoutOccurrence] = [markStep(1), markStep(2), markStep()].map(input => buildTestStepIdentifier(input).id);

      expect({
        distinct: new Set([first, second, withoutOccurrence]).size,
        withoutOccurrence,
      }).toStrictEqual({
        distinct: 3,
        withoutOccurrence: md5('test > mark' + String(new Date(0))),
      });
    });

    it('should return empty string for empty titlePath', () => {
      const result = buildTestStepIdentifier(new TestStepFixture('test.step', '', undefined, []));

      expect(result.id).toMatch(/^[\da-f]{32}$/);
      expect(result.name).toStrictEqual('');
    });
  });
});

