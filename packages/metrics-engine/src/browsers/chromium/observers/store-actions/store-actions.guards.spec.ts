import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  isStoreActionsSnapshot,
} from './store-actions.guards';

describe('Store actions snapshot guard', () => {
  const snapshot = {
    actions: [{type: 'user/load'}, {type: 'user/loaded', payload: '{"id":1}'}],
    overflow: 0,
    truncated: 1,
    failed: 2,
    foreign: false,
  };

  it('accepts the buffer the shim writes', () => {
    expect(isStoreActionsSnapshot(snapshot)).toBe(true);
  });

  it('rejects counters the page forged out of range', () => {
    expect({
      negativeOverflow: isStoreActionsSnapshot({...snapshot, overflow: -1}),
      infiniteOverflow: isStoreActionsSnapshot({...snapshot, overflow: Number.POSITIVE_INFINITY}),
      nanTruncated: isStoreActionsSnapshot({...snapshot, truncated: Number.NaN}),
      negativeFailed: isStoreActionsSnapshot({...snapshot, failed: -0.5}),
      stringFailed: isStoreActionsSnapshot({...snapshot, failed: '1'}),
    }).toStrictEqual({
      negativeOverflow: false,
      infiniteOverflow: false,
      nanTruncated: false,
      negativeFailed: false,
      stringFailed: false,
    });
  });
});
