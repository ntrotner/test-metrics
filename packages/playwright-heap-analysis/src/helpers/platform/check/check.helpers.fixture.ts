import {
  type Page,
} from '@playwright/test';
import {
  vi,
} from 'vitest';
import {
  type CDPSessionFixture,
} from '../capture/capture.helpers.fixture';

/**
 * Page whose scripts run in the spec itself
 */
export class PageFixture {
  public isClosed = vi.fn(() => false);

  public evaluate = vi.fn(async (script: () => unknown) => script());

  public marker = {
    evaluate: vi.fn(async (script: () => unknown) => script()),
    dispose: vi.fn(async () => {}),
  };

  public evaluateHandle = vi.fn(async (_script: () => unknown) => this.marker);

  // eslint-disable-next-line @typescript-eslint/naming-convention -- keeps the name of Playwright's method
  public newCDPSession = vi.fn(async (_page: unknown) => this.session.session);

  constructor(private readonly session: CDPSessionFixture) {}

  /**
   * The fixture as the page it stands in for, to hand it to the check
   */
  public get page(): Page {
    return this as unknown as Page;
  }

  // fallow-ignore-next-line unused-class-member -- called by the check, which only knows the type of Playwright
  public context() {
    // eslint-disable-next-line @typescript-eslint/naming-convention -- keeps the name of Playwright's method
    return {newCDPSession: this.newCDPSession};
  }
}
