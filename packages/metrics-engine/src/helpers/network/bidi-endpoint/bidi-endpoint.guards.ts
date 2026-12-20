import {
  bidiEndpointProtocols,
  bidiLoopbackHosts,
} from './bidi-endpoint.consts';

/**
 * Whether a value is a parseable `ws:` or `wss:` URL, the only endpoints a BiDi session connects to
 *
 * @param value endpoint from the options or a browser log
 */
export function isBidiEndpoint(value: unknown): value is string {
  return typeof value === 'string' && URL.canParse(value) && bidiEndpointProtocols.includes(new URL(value).protocol);
}

/**
 * Whether a value is a BiDi endpoint on the local machine, the only kind trusted from a log that pages can write to
 *
 * @param value endpoint read from a browser log
 */
export function isLoopbackBidiEndpoint(value: unknown): value is string {
  return isBidiEndpoint(value) && bidiLoopbackHosts.includes(new URL(value).hostname);
}
