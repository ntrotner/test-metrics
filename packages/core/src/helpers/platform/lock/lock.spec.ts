import {
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';
import {
  Lock,
} from '.';

/**
 * Release a lock that was acquired, so a test fails right away when it wasn't
 *
 * @param unlock what `lock()` returned
 */
function release(unlock: (() => void) | false): void {
  if (unlock === false) {
    throw new Error('The lock was not acquired');
  }

  unlock();
}

describe('Lock helpers', () => {
  let lock: Lock;

  beforeEach(() => {
    lock = new Lock();
  });

  it('should be created', () => {
    expect(lock).toBeDefined();
  });

  it('should be unlocked by default', () => {
    expect(lock.isLocked()).toStrictEqual(false);
  });

  it('should be locked when lock was called and unlocked on callback', () => {
    const unlock = lock.lock();

    expect(lock.isLocked()).toStrictEqual(true);
    expect(unlock).not.toStrictEqual(false);

    release(unlock);

    expect(lock.isLocked()).toStrictEqual(false);
  });

  it('should notify waiting subject on unlock event', async () => {
    const unlock = lock.lock();

    expect(lock.isLocked()).toStrictEqual(true);
    const notificationPromise = lock.notifyOnUnlock();
    release(unlock);

    await expect(notificationPromise).resolves.toBeUndefined();
  });

  it('should not allow lock when already locked', async () => {
    const unlock = lock.lock();

    expect(lock.isLocked()).toStrictEqual(true);
    expect(lock.lock()).toStrictEqual(false);
    release(unlock);
  });
});

