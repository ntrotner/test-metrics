import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  isBidiEndpoint,
  isLoopbackBidiEndpoint,
} from '.';

describe('bidi endpoint guards', () => {
  it.each(['ws://127.0.0.1:9222', 'wss://firefox.example:443/session'])('should accept %s', endpoint => {
    expect(isBidiEndpoint(endpoint)).toBe(true);
  });

  it.each([['http URL', 'http://127.0.0.1:9222'], ['no URL', 'ws://[::1'], ['number', 9222], ['undefined', undefined]])('should reject a %s', (_label, endpoint) => {
    expect(isBidiEndpoint(endpoint)).toBe(false);
  });

  it.each(['ws://127.0.0.1:9222', 'ws://[::1]:9222/session', 'wss://localhost:9222'])('should accept the loopback endpoint %s', endpoint => {
    expect(isLoopbackBidiEndpoint(endpoint)).toBe(true);
  });

  it.each([['remote host', 'ws://firefox.example:9222'], ['other address', 'ws://10.0.0.5:9222'], ['http URL', 'http://127.0.0.1:9222']])('should reject a loopback check of a %s', (_label, endpoint) => {
    expect(isLoopbackBidiEndpoint(endpoint)).toBe(false);
  });
});
