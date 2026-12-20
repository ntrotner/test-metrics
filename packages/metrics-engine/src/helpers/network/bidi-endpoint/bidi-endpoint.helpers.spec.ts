import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  findBidiEndpoint,
} from '.';

describe('bidi endpoint helpers', () => {
  it('should find the endpoint of an IPv6 host', () => {
    const log = '1766000000000\tRemoteAgent\tINFO\tWebDriver BiDi listening on ws://[::1]:9222\n';

    expect(findBidiEndpoint(log)).toBe('ws://[::1]:9222');
  });

  it('should return undefined without the listening line', () => {
    expect(findBidiEndpoint('*** You are running in headless mode.\nRemoteAgent\tWARN\tTLS certificate errors will be ignored\n')).toBeUndefined();
  });

  it('should take the first of two listening lines', () => {
    const log = 'WebDriver BiDi listening on ws://127.0.0.1:9222\nWebDriver BiDi listening on ws://127.0.0.1:9333\n';

    expect(findBidiEndpoint(log)).toBe('ws://127.0.0.1:9222');
  });

  it('should return undefined for an endpoint that is no URL', () => {
    expect(findBidiEndpoint('WebDriver BiDi listening on ws://[::1\n')).toBeUndefined();
  });
});
