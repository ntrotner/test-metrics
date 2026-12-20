import {
  vi,
} from 'vitest';
import {
  type BrowserClient,
} from './browser.interfaces';

export class BrowserClientFixture {
  public getMetric = vi.fn();
  public destroy = vi.fn();

  /**
   * The fixture as the browser client it stands in for, to hand it to the metrics engine
   */
  public get client(): BrowserClient {
    return this as unknown as BrowserClient;
  }
}
