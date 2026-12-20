import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  findBidiEndpoint,
  toBidiSessionEndpoint,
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

  it.each([
    ['a plain line', 'WebDriver BiDi listening on ws://localhost:9222\n', 'ws://localhost:9222'],
    ['a Windows line ending', 'WebDriver BiDi listening on ws://127.0.0.1:9222\r\nStarted\r\n', 'ws://127.0.0.1:9222'],
  ])('should find the endpoint on %s', (_label, log, endpoint) => {
    expect(findBidiEndpoint(log)).toBe(endpoint);
  });

  it.each([
    ['in page console output', 'console.log: "WebDriver BiDi listening on ws://127.0.0.1:9222"\n'],
    ['followed by more text on its line', 'WebDriver BiDi listening on ws://127.0.0.1:9222 and more\n'],
    ['on a remote host', 'WebDriver BiDi listening on ws://attacker.example:9222\n'],
    ['on a last line Firefox is still writing', 'Started\nWebDriver BiDi listening on ws://127.0.0.1:92'],
  ])('should ignore an announcement %s', (_label, log) => {
    expect(findBidiEndpoint(log)).toBeUndefined();
  });

  it('should return undefined for an endpoint that is no URL', () => {
    expect(findBidiEndpoint('WebDriver BiDi listening on ws://[::1\n')).toBeUndefined();
  });

  it.each([
    ['ws://[::1]:9222', 'ws://[::1]:9222/session'],
    ['ws://127.0.0.1:9222/session', 'ws://127.0.0.1:9222/session'],
    ['wss://firefox.example/bidi', 'wss://firefox.example/bidi'],
  ])('should open new sessions of %s on %s', (endpoint, sessionEndpoint) => {
    expect(toBidiSessionEndpoint(endpoint)).toBe(sessionEndpoint);
  });
});
