import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  configuredDebuggingPortOf,
  withDebuggingPortArgument,
} from '.';

describe('debugging port helpers', () => {
  describe('withDebuggingPortArgument', () => {
    it('should replace the debugging port and keep the other arguments', () => {
      expect(withDebuggingPortArgument(['--headless', '--remote-debugging-port=9222'], 9224)).toStrictEqual(['--headless', '--remote-debugging-port=9224']);
    });
  });

  describe('configuredDebuggingPortOf', () => {
    it('should read the configured port', () => {
      expect(configuredDebuggingPortOf(['--headless', '--remote-debugging-port=9333'])).toBe(9333);
    });

    it('should return undefined without a port', () => {
      expect(configuredDebuggingPortOf(['--headless'])).toBeUndefined();
    });
  });
});
