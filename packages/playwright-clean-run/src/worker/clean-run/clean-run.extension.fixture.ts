import type {
  BrowserContext,
  TestInfo,
} from '@playwright/test';
import type {
  CleanRunTestFixtures,
  CleanRunTestOptions,
} from './clean-run.interfaces';

/**
 * Fixture that hands out `watchContext` and checks the test, as Playwright calls it
 */
type WatchContextFixture = (
  fixtures: Pick<CleanRunTestOptions, 'cleanRun'> & {cleanRunChecks?: unknown} & {context: BrowserContext; browserName: string; baseURL?: string | undefined},
  use: (watchContext: CleanRunTestFixtures['watchContext']) => Promise<void>,
  testInfo: TestInfo,
) => Promise<void>;

/**
 * Test type of Playwright that records the fixtures it's extended with
 */
class PlaywrightTestFixture {
  private extension: Record<string, unknown> = {};

  /**
   * Option of the extension with its settings
   */
  public get option(): unknown {
    return this.extension['cleanRun'];
  }

  /**
   * Option `cleanRunChecks` of the extension with its settings
   */
  public get checksOption(): unknown {
    return this.extension['cleanRunChecks'];
  }

  /**
   * Fixture `watchContext` of the extension with its settings
   */
  public get watchContext(): [WatchContextFixture, {auto: boolean}] {
    return this.extension['watchContext'] as [WatchContextFixture, {auto: boolean}];
  }

  /**
   * Called by the extension in place of Playwright's `test.extend`
   */
  public extend(extension: Record<string, unknown>): this {
    this.extension = extension;
    return this;
  }
}

/**
 * Stands in for the `test` of Playwright, which the extension extends when it is loaded
 */
export const playwrightTest = new PlaywrightTestFixture();

/**
 * Info of a test, whose status a spec can change before the check
 */
export class TestInfoFixture {
  public status = 'passed';
  public expectedStatus = 'passed';
  public readonly annotations: Array<{type: string; description?: string}> = [];

  /**
   * @param rootDir folder of the spec file, which the baseline is written next to
   */
  constructor(private readonly rootDir: string) {}

  /**
   * What the check reads of the test info, as the type it stands in for
   */
  public get testInfo(): TestInfo {
    return {
      status: this.status,
      expectedStatus: this.expectedStatus,
      annotations: this.annotations,
      titlePath: ['shop.spec.ts', 'opens the shop'],
      project: {name: 'chromium'},
      config: {rootDir: this.rootDir},
    } as unknown as TestInfo;
  }
}
