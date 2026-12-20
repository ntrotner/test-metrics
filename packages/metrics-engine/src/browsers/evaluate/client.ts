import type CDP from 'chrome-remote-interface';
import {
  type SupportedBrowsers,
} from '@test-metrics/core';
import {
  createCdpSessionClient,
} from '../chromium/session-client';

/**
 * Client for browsers without CDP, e.g. Firefox and WebKit, which only supports `Runtime.evaluate` by
 * running the expression in the page. Every other command fails, and events are never emitted.
 *
 * @param evaluate runs an expression in the page and returns its value, e.g. `page.evaluate`
 * @param browser name of the browser, for error messages
 */
export function createEvaluateClient(evaluate: (expression: string) => Promise<unknown>, browser: SupportedBrowsers): CDP.Client {
  const send = async (method: string, parameters?: Record<string, unknown>): Promise<unknown> => {
    if (method !== 'Runtime.evaluate') {
      throw new Error(`${method} is not available in ${browser}`);
    }

    try {
      const expression = typeof parameters?.expression === 'string' ? parameters.expression : '';
      const value = await evaluate(expression);
      return {result: {type: typeof value === 'object' && value !== null ? 'object' : typeof value, value}};
    } catch (error: unknown) {
      return {result: {type: 'object', subtype: 'error'}, exceptionDetails: {text: String(error)}};
    }
  };

  return createCdpSessionClient({
    send,
    on() {},
    off() {},
  });
}
