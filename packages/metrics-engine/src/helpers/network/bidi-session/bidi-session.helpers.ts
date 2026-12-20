import {
  type CdpSessionLike,
} from '../../../browsers/chromium/chromium-session.interfaces';
import {
  type BidiConnection,
} from '../../platform/bidi-connection';
import {
  emptyBidiNetworkState,
  translateBidiNetworkEvent,
} from '../bidi-network';
import {
  bidiNetworkEvents,
} from './bidi-session.consts';
import {
  isBidiEvaluateException,
  isBidiEvaluateSuccess,
} from './bidi-session.guards';

/**
 * Whether an event belongs to another browsing context, which its own session translates. Events without a context
 * pass, so the translation logs the malformed ones.
 *
 * @param parameters params of a BiDi network event, still unchecked
 * @param context id of the browsing context of the session
 */
function isOfOtherContext(parameters: unknown, context: string): boolean {
  return typeof parameters === 'object' && parameters !== null && 'context' in parameters
    && typeof parameters.context === 'string' && parameters.context !== context;
}

/**
 * Result of `Runtime.evaluate` for a value taken by value
 *
 * @param value value the expression returned
 */
function cdpValue(value: unknown): {result: {type: string; value: unknown}} {
  return {result: {type: typeof value === 'object' && value !== null ? 'object' : typeof value, value}};
}

/**
 * Result of `Runtime.evaluate` for an exception thrown in the page
 *
 * @param text description of the exception
 */
function cdpException(text: string): {result: {type: string; subtype: string}; exceptionDetails: {text: string}} {
  return {result: {type: 'object', subtype: 'error'}, exceptionDetails: {text}};
}

/**
 * `Runtime.evaluate` with `returnByValue` as `script.evaluate`. BiDi serializes objects as remote values,
 * so the page returns the value as JSON, which CDP's by-value result also is.
 *
 * @param connection BiDi connection with a session
 * @param context id of the browsing context to evaluate in
 * @param expression JavaScript expression evaluated in the page
 */
async function evaluate(connection: BidiConnection, context: string, expression: string): Promise<unknown> {
  const evaluated = await connection.send('script.evaluate', {
    expression: `(async () => JSON.stringify(await (${expression})))()`,
    target: {context},
    awaitPromise: true,
    resultOwnership: 'none',
  });
  if (isBidiEvaluateException(evaluated)) {
    return cdpException(evaluated.exceptionDetails.text);
  }

  if (!isBidiEvaluateSuccess(evaluated)) {
    throw new Error('script.evaluate returned a malformed result');
  }

  const json = evaluated.result.value;
  if (typeof json !== 'string') {
    return cdpValue(undefined);
  }

  try {
    return cdpValue(JSON.parse(json));
  } catch (error: unknown) {
    return cdpException(`The page returned no JSON: ${String(error)}`);
  }
}

/**
 * CDP session over a WebDriver BiDi connection of Firefox, for the observers that run on BiDi
 *
 * @param connection BiDi connection with a session
 * @param context id of the top-level browsing context whose page is measured
 */
export function createBidiSession(connection: BidiConnection, context: string): CdpSessionLike {
  const listeners = new Map<string, Set<(parameters: unknown) => void>>();
  let state = emptyBidiNetworkState;
  const receive = (method: string, parameters: unknown): void => {
    if (isOfOtherContext(parameters, context)) {
      return;
    }

    const {event, state: next} = translateBidiNetworkEvent(method, parameters, state);
    state = next;
    if (event === undefined) {
      return;
    }

    for (const listener of listeners.get(event.method) ?? []) {
      listener(event.parameters);
    }
  };

  for (const method of bidiNetworkEvents) {
    connection.on(method, parameters => {
      receive(method, parameters);
    });
  }

  return {
    async send(method: string, parameters?: Record<string, unknown>) {
      if (method === 'Runtime.evaluate') {
        const expression = parameters?.['expression'];
        return evaluate(connection, context, typeof expression === 'string' ? expression : 'undefined');
      }

      if (method === 'Network.enable') {
        await connection.send('session.subscribe', {events: bidiNetworkEvents, contexts: [context]});
        return {};
      }

      throw new Error(`${method} is not available in firefox`);
    },
    on(event: string, listener: (parameters: unknown) => void) {
      listeners.set(event, new Set([...listeners.get(event) ?? [], listener]));
    },
    off(event: string, listener: (parameters: unknown) => void) {
      listeners.get(event)?.delete(listener);
    },
  };
}
