import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  classifyMetric,
} from '.';

describe('Classify metric', () => {
  it('classifies the store action counts as cumulative, the total and per type alike', () => {
    expect({
      count: classifyMetric('storeActions:count'),
      typeCount: classifyMetric('storeActions:count:user_load'),
    }).toStrictEqual({count: 'cumulative', typeCount: 'cumulative'});
  });

  it('keeps the dropped store actions a gauge', () => {
    expect(classifyMetric('storeActions:dropped')).toStrictEqual('gauge');
  });
});
