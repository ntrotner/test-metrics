import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  pickMetrics,
} from './pick-metrics.helpers';

describe('pickMetrics', () => {
  it('should copy only the listed keys with finite numbers and strings', () => {
    const value: unknown = {
      count: 2,
      infinite: Number.POSITIVE_INFINITY,
      missing: Number.NaN,
      label: 'img#hero',
      wrongType: '5',
      unknown: 7,
    };

    expect(pickMetrics(value, ['count', 'infinite', 'missing', 'wrongType', 'absent'], ['label'])).toStrictEqual({count: 2, label: 'img#hero'});
  });

  it('should ignore keys from the prototype and a page-controlled __proto__', () => {
    const value: unknown = JSON.parse('{"__proto__": {"polluted": 1}, "count": 1}');
    const inherited: unknown = Object.create({count: 3});

    const picked = pickMetrics(value, ['__proto__', 'polluted', 'count']);

    expect(picked).toStrictEqual({count: 1});
    expect(Object.getPrototypeOf(picked)).toBe(Object.prototype);
    expect(pickMetrics(inherited, ['count'])).toStrictEqual({});
  });

  it('should return no metrics for a value that is not an object', () => {
    expect(pickMetrics(null, ['count'])).toStrictEqual({});
    expect(pickMetrics('count', ['count'])).toStrictEqual({});
  });
});
