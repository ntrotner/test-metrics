import {
  bidiListeningPattern,
  bidiSessionPath,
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

/**
 * URL on which a WebDriver BiDi endpoint accepts `session.new`, as Firefox logs and refuses its bare root
 *
 * @param endpoint WebSocket URL of a valid endpoint, with or without a path
 * @returns the endpoint with `/session` in place of an empty path, any other path unchanged
 */
export function toBidiSessionEndpoint(endpoint: string): string {
  const url = new URL(endpoint);
  if (url.pathname !== '/') {
    return endpoint;
  }

  url.pathname = bidiSessionPath;
  return url.href;
}
