import type {
  BrowserContext,
  ConsoleMessage,
} from '@playwright/test';
import {
  type CustomKind,
} from '../clean-run-entry';

/**
 * What a check reports: a message, or a URL with what is wrong with it. Both are masked before they are kept.
 */
export type CleanRunFinding =
  | {
    message: string;
    /**
     * Page it was found on, whose URLs are reduced to their path like those of `baseURL`; `null` as `message.page()` returns it for a worker
     */
    page?: ReturnType<ConsoleMessage['page']> | undefined;
    url?: never;
    detail?: never;
  }
  | {
    url: string;
    /**
     * What is wrong with the URL, masked on its own
     */
    detail?: string | undefined;
    /**
     * Page it was found on, whose URLs are reduced to their path like those of `baseURL`; `null` as `message.page()` returns it for a worker
     */
    page?: ReturnType<ConsoleMessage['page']> | undefined;
    message?: never;
  };

/**
 * Check of the user, called once for every context of a test before it loads a page. It adds its own listeners to the context and
 * reports what they find, until the test is judged. It has to be synchronous, but its listeners may be async.
 *
 * @example
 * const missingPrice: CleanRunCheck = (context, report) => {
 *   context.on('response', response => {
 *     if (response.headers()['x-price'] === undefined) {
 *       report({url: response.url(), detail: 'has no price'});
 *     }
 *   });
 * };
 */
export type CleanRunCheck = (context: BrowserContext, report: (finding: CleanRunFinding) => void) => void;

/**
 * Check with the kind its findings are recorded as
 */
export type CustomCheck = {
  kind: CustomKind;
  /**
   * The check, which in JavaScript may return anything
   */
  check: (...parameters: Parameters<CleanRunCheck>) => unknown;
};

/**
 * Finding as a check in JavaScript may pass it
 */
export type FindingFields = Partial<Record<'message' | 'url' | 'detail' | 'page', unknown>>;
