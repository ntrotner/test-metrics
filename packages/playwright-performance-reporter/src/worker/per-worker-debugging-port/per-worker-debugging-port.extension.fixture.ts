import {
  type perWorkerDebuggingPort,
} from './per-worker-debugging-port.extension';

/**
 * Launch options of a worker
 */
export type LaunchOptions = {args?: string[]; headless?: boolean};

/**
 * Fixture of `perWorkerDebuggingPort` that provides the launch options, as the specs call it
 */
export type LaunchOptionsFixture = [
  (fixtures: {launchOptions: LaunchOptions}, use: (value: LaunchOptions) => Promise<void>, workerInfo: {parallelIndex: number}) => Promise<void>,
  {scope: string},
];

/**
 * Worker fixtures of `perWorkerDebuggingPort`
 */
export class DebuggingPortFixture {
  constructor(private readonly fixtures: ReturnType<typeof perWorkerDebuggingPort>) {}

  /**
   * Launch options fixture of the worker fixtures
   */
  public get launchOptions(): LaunchOptionsFixture {
    return this.fixtures.launchOptions as LaunchOptionsFixture;
  }
}
