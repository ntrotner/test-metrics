import type CDP from 'chrome-remote-interface';
import {
  isEvaluatedObject,
} from './page-evaluation.guards';

/**
 * Evaluate an expression in the page and take its result by value. A protocol error, an exception thrown
 * in the page or a result that is not an object, e.g. a missing entry returned as null, yields undefined.
 *
 * @param client DevTools connection to the page
 * @param expression JavaScript evaluated in the page
 */
export async function evaluatePageObject(client: CDP.Client, expression: string): Promise<Record<string, unknown> | undefined> {
  return new Promise(resolve => {
    client.send('Runtime.evaluate', {expression, returnByValue: true}, (error, cdpResponse) => {
      const response = cdpResponse && 'result' in cdpResponse ? cdpResponse : undefined;
      const value: unknown = response?.result.value;
      if (Boolean(error) || response?.exceptionDetails !== undefined || !isEvaluatedObject(value)) {
        resolve(undefined);
        return;
      }

      resolve(value);
    });
  });
}
