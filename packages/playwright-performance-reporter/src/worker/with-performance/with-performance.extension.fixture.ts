import {
  type Mock,
  vi,
} from 'vitest';
import type {
  test as playwrightTest,
} from '@playwright/test';

/**
 * Fixture of `withPerformance` that measures a test, as the specs call it
 */
export type CollectorFixture = [
  (fixtures: {context: unknown; browserName: string}, use: () => Promise<void>, testInfo: {attach: Mock}) => Promise<void>,
  {auto: boolean},
];

/**
 * Fixture of `withPerformance` that hands out the API request context, as the specs call it
 */
export type RequestFixture = (
  fixtures: {request: unknown; performanceCollector: {wrapApiRequest: Mock}},
  use: Mock,
) => Promise<void>;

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
   * Fixture of the extension that hands out the API request context
   */
  public get requestFixture(): RequestFixture {
    return this.extension['request'] as RequestFixture;
  }

  /**
   * Collector fixture of the extension
   */
  public get collectorFixture(): CollectorFixture {
    return this.extension['performanceCollector'] as CollectorFixture;
  }
}
