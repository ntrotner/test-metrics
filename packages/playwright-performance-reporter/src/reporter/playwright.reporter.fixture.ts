import {
  type FullConfig,
} from '@playwright/test/reporter';

export class FullConfigFixture {
  constructor(public shard: FullConfig['shard']) {}

  /**
   * The fixture as the config Playwright hands to `onBegin`, which the reporter only reads the shard of
   */
  public get config(): FullConfig {
    return this as unknown as FullConfig;
  }
}
