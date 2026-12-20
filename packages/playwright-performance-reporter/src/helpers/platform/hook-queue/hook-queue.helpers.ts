import {
  type HookKind,
  type WorkerContext,
} from '../../../reporter/reporter.interfaces';
import {
  concurrentHookKinds,
} from './hook-queue.consts';

/**
 * Run a hook after all hooks of the worker that were called before it.
 * Consecutive step begins or step ends run concurrently, as nested steps begin and end at the same time,
 * e.g. the end of an outer step doesn't wait for the end of its inner step while the page closes.
 *
 * @param worker queue of the worker that runs the test
 * @param kind hooks of the same kind run concurrently, others wait for them
 * @param hook measurement of the hook
 */
export async function enqueueHook(worker: Pick<WorkerContext, 'hookQueue' | 'hookBatch'>, kind: HookKind, hook: () => Promise<void>): Promise<void> {
  if (worker.hookBatch?.kind !== kind || !concurrentHookKinds.has(kind)) {
    worker.hookBatch = {kind, start: worker.hookQueue};
  }

  const {start} = worker.hookBatch;
  const running = (async () => {
    await start;
    await hook();
  })();

  // A failing hook must not stop the following hooks
  const previous = worker.hookQueue;
  worker.hookQueue = (async () => {
    await previous;
    try {
      await running;
    } catch {
      // The caller of the hook awaits `running` and gets its error, the queue only keeps the order
    }
  })();

  return running;
}
