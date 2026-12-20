import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  supportsObserver,
} from './supports-observer.helpers';

describe('supportsObserver', () => {
  it('should treat an observer without capabilities as needing the Chrome DevTools Protocol', () => {
    expect({
      withCdp: supportsObserver(undefined, ['cdp']),
      withoutCdp: supportsObserver(undefined, ['evaluate', 'playwright']),
    }).toStrictEqual({withCdp: true, withoutCdp: false});
  });

  it('should not run an observer that lists no capabilities', () => {
    expect(supportsObserver([], ['cdp', 'evaluate', 'playwright', 'bidi-network'])).toBe(false);
  });

  it('should run an observer when one of its capabilities is available among several', () => {
    expect({
      oneMatch: supportsObserver(['cdp', 'bidi-network'], ['evaluate', 'playwright', 'bidi-network']),
      noMatch: supportsObserver(['cdp', 'bidi-network'], ['evaluate', 'playwright']),
    }).toStrictEqual({oneMatch: true, noMatch: false});
  });
});
