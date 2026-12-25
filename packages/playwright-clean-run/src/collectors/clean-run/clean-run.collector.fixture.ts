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
  public openPages: string[] = [];

  /**
   * The fixture as the browser context it stands in for
   */
  public get context(): BrowserContext {
    return this as unknown as BrowserContext;
  }

  // fallow-ignore-next-line unused-class-member -- the collector calls it through the BrowserContext type
  public pages(): string[] {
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
 * What a page threw and did not catch
 */
export const webError = (error: unknown, url = 'https://app.test/cart') => ({error: () => error, page: () => pageOf(url)});
