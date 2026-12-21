import {
  Logger,
  type SnapshotOptions,
} from '@test-metrics/core';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type MockInstance,
  vi,
} from 'vitest';
import {
  acceptSnapshot,
  createSnapshotRecorder,
  resolveSnapshotOptions,
} from './snapshot.helpers';

const enabled: SnapshotOptions = {enabled: true, maxBytes: 64};

describe('snapshot helpers', () => {
  let warningSpy: MockInstance<typeof Logger.warning>;

  beforeEach(() => {
    warningSpy = vi.spyOn(Logger, 'warning').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should accept a snapshot of exactly maxBytes without a warning', () => {
    expect(acceptSnapshot({
      name: 'cart', value: 'abc', maxBytes: 5, target: 'page-1',
    })).toStrictEqual('abc');
    expect(warningSpy).not.toHaveBeenCalled();
  });

  it('should drop a snapshot of maxBytes + 1 with one warning that names the snapshot and the target', () => {
    expect(acceptSnapshot({
      name: 'cart', value: 'abcd', maxBytes: 5, target: 'page-1',
    })).toBeUndefined();
    expect(warningSpy.mock.calls).toStrictEqual([['Snapshot "cart" of target page-1 dropped: 6 bytes exceed the limit of 5']]);
  });

  it('should drop a multi-byte snapshot that has fewer characters than maxBytes but more bytes', () => {
    expect(acceptSnapshot({
      name: 'currency', value: '€€', maxBytes: 7, target: 'page-1',
    })).toBeUndefined();
    expect(warningSpy).toHaveBeenCalledOnce();
  });

  it('should drop a value that is no JSON with one warning instead of throwing', () => {
    expect(acceptSnapshot({
      name: 'store', value: {select: () => 1}, maxBytes: 1000, target: 'page-1',
    })).toBeUndefined();
    expect(warningSpy.mock.calls).toStrictEqual([['Snapshot "store" of target page-1 dropped: not a JSON value']]);
  });

  it('should drop a value whose getter throws with one warning instead of throwing', () => {
    const state = {
      get cart(): never {
        throw new Error('store disposed');
      },
    };

    expect(acceptSnapshot({
      name: 'store', value: state, maxBytes: 1000, target: 'page-1',
    })).toBeUndefined();
    expect(warningSpy.mock.calls).toStrictEqual([['Snapshot "store" of target page-1 dropped: reading it failed', 'Error: store disposed']]);
  });

  it('should drop a revoked proxy with one warning instead of throwing', () => {
    const {proxy, revoke} = Proxy.revocable({}, {});
    revoke();

    expect(acceptSnapshot({
      name: 'store', value: proxy, maxBytes: 1000, target: 'page-1',
    })).toBeUndefined();
    expect(warningSpy).toHaveBeenCalledOnce();
  });

  it('should keep the last value recorded under a name', () => {
    const recorder = createSnapshotRecorder({options: enabled, target: 'page-1'});
    recorder.recordSnapshot('cart', {items: 1});
    recorder.recordSnapshot('user', 'ada');
    recorder.recordSnapshot('cart', {items: 2});

    expect(recorder.collected()).toStrictEqual({cart: {items: 2}, user: 'ada'});
  });

  it('should store a copy, so a later change of the recorded object does not reach the snapshot', () => {
    const recorder = createSnapshotRecorder({options: enabled, target: 'page-1'});
    const state = {items: ['a']};
    recorder.recordSnapshot('cart', state);
    state.items.push('b');

    expect(recorder.collected()).toStrictEqual({cart: {items: ['a']}});
  });

  it('should collect undefined when nothing was accepted', () => {
    const recorder = createSnapshotRecorder({options: enabled, target: 'page-1'});
    recorder.recordSnapshot('too-large', 'x'.repeat(100));
    recorder.recordSnapshot('invalid', Number.NaN);

    expect({collected: recorder.collected(), warnings: warningSpy.mock.calls.length}).toStrictEqual({collected: undefined, warnings: 2});
  });

  it.each(['', '__proto__'])('should drop a snapshot named "%s" with one warning', name => {
    const recorder = createSnapshotRecorder({options: enabled, target: 'page-1'});
    recorder.recordSnapshot(name, 'value');

    expect({collected: recorder.collected(), warnings: warningSpy.mock.calls}).toStrictEqual({
      collected: undefined,
      warnings: [[`Snapshot "${name}" of target page-1 dropped: the name is empty or reserved`]],
    });
  });

  it('should ignore every snapshot silently when snapshots are disabled', () => {
    const recorder = createSnapshotRecorder({options: {enabled: false, maxBytes: 64}, target: 'page-1'});
    recorder.recordSnapshot('cart', {items: 1});
    recorder.recordSnapshot('invalid', Number.NaN);

    expect({collected: recorder.collected(), warnings: warningSpy.mock.calls.length}).toStrictEqual({collected: undefined, warnings: 0});
  });

  it('should resolve no snapshot options to the defaults', () => {
    expect(resolveSnapshotOptions(undefined)).toStrictEqual({enabled: false, maxBytes: 65_536});
  });

  it('should merge partial snapshot options per key over the defaults', () => {
    expect({
      enabledOnly: resolveSnapshotOptions({enabled: true}),
      maxBytesOnly: resolveSnapshotOptions({maxBytes: 128}),
    }).toStrictEqual({
      enabledOnly: {enabled: true, maxBytes: 65_536},
      maxBytesOnly: {enabled: false, maxBytes: 128},
    });
  });
});
