import {
  type Lock,
} from '@test-metrics/core';
import {
  type ObserverHook,
} from './observer-command.interfaces';

/**
 * Runs the CDP commands of an observer's hook and rethrows a failure as an Error that names the observer and the hook,
 * with the failure as its cause
 *
 * @param observerName class name of the observer, the start of the message
 * @param hook hook the commands run in
 * @param commands the CDP commands of the hook
 */
export async function runObserverCommand<Result>(observerName: string, hook: ObserverHook, commands: () => Promise<Result>): Promise<Result> {
  try {
    return await commands();
  } catch (error: unknown) {
    throw new Error(`${observerName}.${hook} command failed: ${String(error)}`, {cause: error});
  }
}

/**
 * Runs the start commands of an observer while it holds its start lock, so a second start fails instead of racing the
 * first; the lock is released again also when a command fails
 *
 * @param observerName class name of the observer, the start of the message
 * @param startLock lock the observer holds while it starts
 * @param commands the CDP commands of the start
 */
export async function startLocked(observerName: string, startLock: Lock, commands: () => Promise<void>): Promise<void> {
  const unlock = startLock.lock();
  if (unlock === false) {
    throw new Error(`${observerName}.onStart command failed: Start already running`);
  }

  try {
    await runObserverCommand(observerName, 'onStart', commands);
  } finally {
    unlock();
  }
}
