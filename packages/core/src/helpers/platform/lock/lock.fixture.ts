import {
  vi,
} from 'vitest';

export class LockFixture {
  public isLocked = vi.fn(() => false);
  public notifyOnUnlock = vi.fn(async () => {});
}
