import {
  bidiListeningPattern,
} from './bidi-endpoint.consts';
import {
  isBidiEndpoint,
} from './bidi-endpoint.guards';

/**
 * WebDriver BiDi endpoint that Firefox announces in its log
 *
 * @param logText output of Firefox started with `--remote-debugging-port`
 * @returns the WebSocket URL of the first announcement, undefined before Firefox logs a valid one
 */
export function findBidiEndpoint(logText: string): string | undefined {
  const endpoint = bidiListeningPattern.exec(logText)?.[1];
  return isBidiEndpoint(endpoint) ? endpoint : undefined;
}
