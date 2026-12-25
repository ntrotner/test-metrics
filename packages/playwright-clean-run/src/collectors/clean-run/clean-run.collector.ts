import type {
  BrowserContext,
  ConsoleMessage,
} from '@playwright/test';
import {
  type CleanRunEntry,
  type CleanRunEntryKind,
} from '../../helpers/performance/clean-run-entry';
import {
  maskMessage,
} from '../../helpers/performance/mask';
import {
  chromeNetworkMessage,
  unreadablePlaceholder,
} from './clean-run.consts';

/**
 * Records what the pages of a context do wrong, popups included. Masks every message on arrival, so it never holds a raw one.
 */
export class CleanRunCollector {
  public readonly entries: CleanRunEntry[] = [];
  public pages = 0;
  public requests = 0;
  private readonly baseOrigin: string | undefined;

  constructor(baseURL: string | undefined) {
    this.baseOrigin = this.originOf(baseURL);
  }

  /**
   * Record from now on, until the context closes
   *
   * @param context browser context of the test
   */
  public observeContext(context: BrowserContext): void {
    // A persistent context has a page from the start
    this.pages += context.pages().length;
    context.on('page', () => {
      this.pages++;
    });
    context.on('request', () => {
      this.requests++;
    });
    context.on('console', message => {
      if (message.type() === 'error' && !this.isPrintedByChrome(message)) {
        this.record('console-error', message.page(), () => message.text());
      }
    });
    context.on('weberror', webError => {
      this.record('page-error', webError.page(), () => this.describeError(webError.error()));
    });
  }

  /**
   * Chrome's own message about a failed response, which passes no arguments, unlike a call of `console.error`
   *
   * @param message console message of type `error`
   */
  private isPrintedByChrome(message: ConsoleMessage): boolean {
    return message.text().startsWith(chromeNetworkMessage) && message.args().length === 0;
  }

  /**
   * Add the masked entry of a message
   *
   * @param kind what went wrong
   * @param page page it went wrong in, missing for a message of a worker
   * @param read returns the raw message
   */
  private record(kind: CleanRunEntryKind, page: ReturnType<ConsoleMessage['page']>, read: () => string): void {
    let text: string;
    try {
      const origins = [this.baseOrigin, this.originOf(page?.mainFrame().url())].filter(origin => origin !== undefined);
      text = maskMessage(read(), origins);
    } catch {
      // The entry still counts, but neither the message nor the error may be kept, as both can hold a secret
      text = unreadablePlaceholder;
    }

    this.entries.push({kind, text});
  }

  /**
   * Name and message without the stack, whose positions change with every build
   *
   * @param error what the page threw, which may be anything
   */
  private describeError(error: unknown): string {
    if (!(error instanceof Error)) {
      return String(error);
    }

    return error.name === '' ? error.message : `${error.name}: ${error.message}`;
  }

  /**
   * Origin of a URL, `undefined` for one without, e.g. `about:blank`
   *
   * @param url URL that may be missing or invalid
   */
  private originOf(url: string | undefined): string | undefined {
    if (url === undefined || !URL.canParse(url)) {
      return undefined;
    }

    const {origin} = new URL(url);
    return origin === 'null' ? undefined : origin;
  }
}
