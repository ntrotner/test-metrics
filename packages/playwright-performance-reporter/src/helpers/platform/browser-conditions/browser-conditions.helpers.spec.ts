import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  resolveBrowserConditions,
} from '.';

describe('resolveBrowserConditions', () => {
  it('should keep the conditions of chromium and list the browsers that ignore theirs', () => {
    const {conditions, ignored} = resolveBrowserConditions({
      chromium: {conditions: {cpuSlowdown: 4}},
      firefox: {conditions: {cpuSlowdown: 2}},
    });

    expect(conditions.chromium).toMatchObject({cpuSlowdown: 4});
    expect(conditions.firefox).toBeUndefined();
    expect(ignored).toStrictEqual(['firefox']);
  });

  it('should resolve nothing without conditions', () => {
    expect(resolveBrowserConditions({chromium: {}})).toStrictEqual({conditions: {}, ignored: []});
  });
});
