import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  isBidiEndpoint,
} from '.';

describe('bidi endpoint guards', () => {
  it.each(['ws://127.0.0.1:9222', 'wss://firefox.example:443/session'])('should accept %s', endpoint => {
    expect(isBidiEndpoint(endpoint)).toBe(true);
  });

  it.each([['http URL', 'http://127.0.0.1:9222'], ['no URL', 'ws://[::1'], ['number', 9222], ['undefined', undefined]])('should reject a %s', (_label, endpoint) => {
    expect(isBidiEndpoint(endpoint)).toBe(false);
  });
});
