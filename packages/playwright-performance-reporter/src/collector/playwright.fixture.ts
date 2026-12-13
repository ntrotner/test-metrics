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

  constructor(private currentUrl: string) {
    super();
  }

  public url() {
    return this.currentUrl;
  }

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
  public testId = 'test-1';
  public titlePath = ['example.spec.ts', 'suite', 'test'];
  public project = {name: 'chromium'};
  public repeatEachIndex = 2;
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
