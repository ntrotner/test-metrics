import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  isResultAccumulator,
} from '.';

describe('Result accumulator helpers', () => {
  describe('isResultAccumulator', () => {
    it('should accept an object of tests', () => {
      expect(isResultAccumulator({})).toBe(true);
      expect(isResultAccumulator({case: {}})).toBe(true);
      expect(isResultAccumulator({
        case: {
          step: {
            name: 'test', startMetrics: [], stopMetrics: [{metric: {lcp: 1}}], samplingMetrics: [],
          },
        },
      })).toBe(true);
    });

    it.each([
      ['a list of steps', {case: []}],
      ['missing steps', {case: null}],
      ['a step without its lists of measurements', {case: {step: {name: 'test'}}}],
      ['a measurement without metrics', {case: {step: {startMetrics: [], stopMetrics: [{id: 'page'}], samplingMetrics: []}}}],
    ])('should reject %s', (_, value) => {
      expect(isResultAccumulator(value)).toBe(false);
    });

    it.each([
      ['null', null],
      ['undefined', undefined],
      ['a boolean', true],
      ['a list', [{case: {}}]],
      ['a number', 1],
      ['a string', 'chunk'],
    ])('should reject %s instead of a chunk', (_, value) => {
      expect(isResultAccumulator(value)).toBe(false);
    });
  });
});
