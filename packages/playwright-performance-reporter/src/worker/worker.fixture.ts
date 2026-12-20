import {
  type Mock,
  vi,
} from 'vitest';
import type {
  test as playwrightTest,
} from '@playwright/test';
import {
  type perWorkerDebuggingPort,
} from './per-worker-debugging-port.extension';

/**
 * Fixture of `withPerformance` that measures a test, as the specs call it
 */
export type CollectorFixture = [
  (fixtures: {context: unknown; browserName: string}, use: () => Promise<void>, testInfo: {attach: Mock}) => Promise<void>,
  {auto: boolean},
];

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
 * Test type of Playwright that records the fixtures it's extended with
 */
export class PlaywrightTestFixture {
  public readonly step = Object.assign(vi.fn(async (_title: string, body: (stepInfo: unknown) => Promise<unknown>) => body({})), {skip: vi.fn()});
  // fallow-ignore-next-line unused-class-member -- withPerformance calls it through the test type of Playwright
  public readonly extend = vi.fn((extension: Record<string, unknown>) => {
    this.extension = extension;
    return {step: this.step, extend: this.extendable ? vi.fn() : undefined};
  });

  private extension: Record<string, unknown> = {};

  /**
   * @param extendable whether the extended test type can be extended again
   */
  constructor(private readonly extendable = true) {}

  /**
   * The fixture as the test type it stands in for, to extend it
   */
  public get test(): typeof playwrightTest {
    return this as unknown as typeof playwrightTest;
  }

  /**
   * Collector fixture of the extension
   */
  public get collectorFixture(): CollectorFixture {
    return this.extension['performanceCollector'] as CollectorFixture;
  }
}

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
