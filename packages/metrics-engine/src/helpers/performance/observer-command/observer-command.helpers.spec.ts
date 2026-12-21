import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  Lock,
} from '@test-metrics/core';
import {
  runObserverCommand,
  startLocked,
} from './observer-command.helpers';

describe('observer-command helpers', () => {
  it('returns what the commands resolve to', async () => {
    await expect(runObserverCommand('SomeObserver', 'onStop', async () => 42)).resolves.toBe(42);
  });

  it('wraps a failing command with the observer, the hook and its cause', async () => {
    const cause = new Error('Target closed');

    await expect(runObserverCommand('SomeObserver', 'onStop', async () => {
      throw cause;
    }))
      .rejects.toStrictEqual(new Error('SomeObserver.onStop command failed: Error: Target closed', {cause}));
  });

  it('rejects a second start while the first one holds the lock', async () => {
    const lock = new Lock();
    const first = startLocked('SomeObserver', lock, async () => {});

    await expect(startLocked('SomeObserver', lock, async () => {})).rejects.toThrow('SomeObserver.onStart command failed: Start already running');
    await first;
  });

  it('releases the lock after a failing start', async () => {
    const lock = new Lock();
    const cause = new Error('Profiler is busy');

    await expect(startLocked('SomeObserver', lock, async () => {
      throw cause;
    }))
      .rejects.toStrictEqual(new Error('SomeObserver.onStart command failed: Error: Profiler is busy', {cause}));
    expect(lock.isLocked()).toBe(false);
  });
});
