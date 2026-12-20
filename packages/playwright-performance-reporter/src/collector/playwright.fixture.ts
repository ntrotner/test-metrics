/* eslint-disable unicorn/prefer-event-target -- mirrors Playwright's pages, contexts and sessions, which are EventEmitters */
import {
  EventEmitter,
} from 'node:events';
import {
  vi,
} from 'vitest';
import type {
  APIRequestContext,
  BrowserContext,
  TestInfo,
} from '@playwright/test';

export class PageFixture extends EventEmitter {
  public readonly frame = {url: () => this.currentUrl};

  public evaluate = vi.fn(async (_expression: string): Promise<unknown> => undefined);

  constructor(private currentUrl: string) {
    super();
  }

  // fallow-ignore-next-line unused-class-member -- the collector calls it through the Page type
  public url() {
    return this.currentUrl;
  }

  // fallow-ignore-next-line unused-class-member -- the collector calls it through the Page type
  public mainFrame() {
    return this.frame;
  }

  public navigate(url: string) {
    this.currentUrl = url;
    this.emit('framenavigated', this.frame);
  }
}

export class BrowserContextFixture extends EventEmitter {
  public readonly session = Object.assign(new EventEmitter(), {
    send: vi.fn(async () => ({metrics: [{name: 'JSHeapUsedSize', value: 42}]})),
  });

  // eslint-disable-next-line @typescript-eslint/naming-convention -- mirrors the Playwright API
  public newCDPSession = vi.fn(async () => this.session);

  constructor(private readonly openPages: PageFixture[] = []) {
    super();
  }

  // fallow-ignore-next-line unused-class-member -- the collector calls it through the BrowserContext type
  public pages() {
    return this.openPages;
  }

  /**
   * The fixture as the browser context it stands in for, to observe it
   */
  public get context(): BrowserContext {
    return this as unknown as BrowserContext;
  }
}

export class TestInfoFixture {
  // fallow-ignore-next-line unused-class-member -- the collector reads it through the TestInfo type
  public testId = 'test-1';
  // fallow-ignore-next-line unused-class-member -- the collector reads it through the TestInfo type
  public titlePath = ['example.spec.ts', 'suite', 'test'];
  // fallow-ignore-next-line unused-class-member -- the collector reads it through the TestInfo type
  public project = {name: 'chromium'};
  // fallow-ignore-next-line unused-class-member -- the collector reads it through the TestInfo type
  public repeatEachIndex = 2;
  // fallow-ignore-next-line unused-class-member -- the collector reads it through the TestInfo type
  public retry = 1;

  /**
   * The fixture as the test info it stands in for, to create a collector
   */
  public get testInfo(): TestInfo {
    return this as unknown as TestInfo;
  }
}

export class ApiRequestContextFixture {
  public get = vi.fn();
  public fetch = vi.fn();
  public post = vi.fn();
  public storageState = vi.fn();

  /**
   * The fixture as the API request context it stands in for, to wrap it
   */
  public get request(): APIRequestContext {
    return this as unknown as APIRequestContext;
  }
}
