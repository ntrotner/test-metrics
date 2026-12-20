import {
  bidiEndpointProtocols,
} from './bidi-endpoint.consts';

/**
 * Whether a value is a parseable `ws:` or `wss:` URL, the only endpoints a BiDi session connects to
 *
 * @param value endpoint from the options or a browser log
 */
export function isBidiEndpoint(value: unknown): value is string {
  return typeof value === 'string' && URL.canParse(value) && bidiEndpointProtocols.includes(new URL(value).protocol);
}
