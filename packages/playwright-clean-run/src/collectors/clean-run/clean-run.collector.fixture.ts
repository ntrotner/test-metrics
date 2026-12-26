/* eslint-disable unicorn/prefer-event-target -- mirrors Playwright's browser context, which is an EventEmitter */
import {
  EventEmitter,
} from 'node:events';
import type {
  BrowserContext,
} from '@playwright/test';

/**
 * Emits the events of a browser context
 */
export class ContextFixture extends EventEmitter {
  public openPages: PageFixture[] = [];

  /**
   * The fixture as the browser context it stands in for
   */
  public get context(): BrowserContext {
    return this as unknown as BrowserContext;
  }

  // fallow-ignore-next-line unused-class-member -- the collector calls it through the BrowserContext type
  public pages(): PageFixture[] {
    return this.openPages;
  }
}

/**
 * Page as far as an event names it
 *
 * @param url address of its main frame
 */
const pageOf = (url: string) => ({mainFrame: () => ({url: () => url})});

/**
 * Console message of a page
 */
export const consoleMessage = (text: string, {type = 'error', url = 'https://app.test/cart', argumentCount = 1} = {}) => ({
  type: () => type, text: () => text, args: () => Array.from({length: argumentCount}), page: () => pageOf(url),
});

/**
 * What the collector asks a frame for
 */
type FrameFixture = {
  url: () => string;
  page: () => PageFixture;
  parentFrame: () => FrameFixture | undefined;
  isDetached: () => boolean;
};

/**
 * Page that emits its own events, with its main frame and one frame in it
 */
export class PageFixture extends EventEmitter {
  public readonly main: FrameFixture = {
    url: () => this.address, page: () => this, parentFrame: () => undefined, isDetached: () => false,
  };

  public readonly child: FrameFixture = {
    ...this.main, url: () => this.childAddress, parentFrame: () => this.main, isDetached: () => this.childDetached,
  };

  public childAddress = 'about:blank';
  public childDetached = false;

  constructor(public address = 'https://app.test/cart') {
    super();
  }

  // fallow-ignore-next-line unused-class-member -- the collector calls it through the Page type
  public mainFrame(): FrameFixture {
    return this.main;
  }
}

/**
 * Request of a page
 *
 * @param url address it goes to
 * @param options what differs from a `fetch` of the main frame; with `hasFrame: false` it throws like one of a service worker
 */
export const requestOf = (url: string, {
  method = 'GET', type = 'fetch', frame = new PageFixture().main, hasFrame = true, failure = '', navigation = false,
} = {}) => ({
  url: () => url,
  method: () => method,
  resourceType: () => type,
  failure: () => ({errorText: failure}),
  isNavigationRequest: () => navigation,
  frame() {
    if (!hasFrame) {
      throw new Error('Service Worker requests do not have an associated frame.');
    }

    return frame;
  },
});

/**
 * Response to a request
 */
export const responseTo = (request: ReturnType<typeof requestOf>, status = 200) => ({status: () => status, request: () => request});

/**
 * What a page threw and did not catch
 */
export const webError = (error: unknown, url = 'https://app.test/cart') => ({error: () => error, page: () => pageOf(url)});
