import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  joinSequence,
  signatureMetrics,
  splitSequence,
} from '.';

describe('Signature sequence', () => {
  it('joins the entries with the separator', () => {
    expect(joinSequence(['user/load', 'user/loaded', 'user/load'])).toBe('user/load,user/loaded,user/load');
  });

  it('splits a joined sequence back into its entries', () => {
    expect(splitSequence('user/load,user/loaded')).toStrictEqual(['user/load', 'user/loaded']);
  });

  it('splits the empty string into no entries', () => {
    expect(splitSequence('')).toStrictEqual([]);
  });

  it('registers the store actions sequence with its payload digest and the event log with its file', () => {
    expect([...signatureMetrics]).toStrictEqual([
      ['storeActions:sequence', {digest: 'storeActions:payloadDigest'}],
      ['eventLogSignature', {file: 'eventLogFile'}],
    ]);
  });
});
