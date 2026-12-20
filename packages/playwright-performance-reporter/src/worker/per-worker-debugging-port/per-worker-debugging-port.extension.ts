import type {
  Fixtures,
  PlaywrightWorkerOptions,
} from '@playwright/test';
import {
  defaultDebuggingPort,
} from '@test-metrics/core';
import {
  withDebuggingPortArgument,
} from '../../helpers/platform/debugging-port';
import {
  type NoExtension,
  type PerWorkerDebuggingPortOptions,
} from './per-worker-debugging-port.interfaces';

/**
 * Launch options that start the browser of every worker with its own remote debugging port,
 * so the reporter can measure multiple workers in parallel.
 * Use together with the reporter option `debuggingPort: {perWorker: true}`.
 *
 * @example
 * import {test as base} from '@playwright/test';
 * import {perWorkerDebuggingPort} from 'playwright-performance-reporter/worker';
 *
 * export const test = base.extend(perWorkerDebuggingPort());
 *
 * @param options first port
 */
export function perWorkerDebuggingPort(options: PerWorkerDebuggingPortOptions = {}): Fixtures<NoExtension, NoExtension, NoExtension, PlaywrightWorkerOptions> {
  const base = options.base ?? defaultDebuggingPort;

  return {
    launchOptions: [async ({launchOptions}, use, workerInfo) => {
      await use({...launchOptions, args: withDebuggingPortArgument(launchOptions.args ?? [], base + workerInfo.parallelIndex)});
    }, {scope: 'worker'}],
  };
}
