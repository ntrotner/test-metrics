import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  enqueueHook,
} from '.';

describe('enqueueHook', () => {
  const queue = () => ({hookQueue: Promise.resolve()});

  it('should run a hook after the hooks called before it', async () => {
    const worker = queue();
    const order: string[] = [];
    let release = () => {};
    const blocked = new Promise<void>(resolve => {
      release = resolve;
    });

    const first = enqueueHook(worker, 'testBegin', async () => {
      await blocked;
      order.push('testBegin');
    });
    const second = enqueueHook(worker, 'stepBegin', async () => {
      order.push('stepBegin');
    });
    release();
    await Promise.all([first, second]);

    expect(order).toStrictEqual(['testBegin', 'stepBegin']);
  });

  it('should run consecutive step ends concurrently', async () => {
    const worker = queue();
    const order: string[] = [];
    let release = () => {};
    const blocked = new Promise<void>(resolve => {
      release = resolve;
    });

    const outer = enqueueHook(worker, 'stepEnd', async () => {
      await blocked;
      order.push('outer');
    });
    const inner = enqueueHook(worker, 'stepEnd', async () => {
      order.push('inner');
    });
    await inner;
    release();
    await outer;

    expect(order).toStrictEqual(['inner', 'outer']);
  });

  it('should keep the queue running after a failing hook and pass the error to its caller', async () => {
    const worker = queue();
    const failing = enqueueHook(worker, 'testBegin', async () => {
      throw new Error('hook failed');
    });

    await expect(failing).rejects.toThrow('hook failed');
    await expect(enqueueHook(worker, 'testEnd', async () => {})).resolves.toBeUndefined();
  });
});
