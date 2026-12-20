import {
  type BidiFetchErrorParameters,
  type BidiFetchTimingInfo,
  type BidiHeader,
  type BidiNetworkParameters,
  type BidiRequestData,
  type BidiResponseData,
  type BidiResponseParameters,
} from './bidi-network.interfaces';

/**
 * Whether a value is an object whose properties can be read
 *
 * @param value part of a BiDi payload
 */
function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/**
 * Whether a value is a header with a string or base64 value
 *
 * @param value entry of `headers` in a BiDi payload
 */
function isBidiHeader(value: unknown): value is BidiHeader {
  return isObject(value) && typeof value['name'] === 'string' && isObject(value['value'])
    && (value['value']['type'] === 'string' || value['value']['type'] === 'base64') && typeof value['value']['value'] === 'string';
}

/**
 * Whether a value is a list of headers
 *
 * @param value `headers` of a BiDi request or response
 */
function isBidiHeaderList(value: unknown): value is BidiHeader[] {
  return Array.isArray(value) && value.every(header => isBidiHeader(header));
}

/**
 * Whether a value holds every phase of a request the translation reads
 *
 * @param value `timings` of a BiDi request
 */
function isBidiFetchTimingInfo(value: unknown): value is BidiFetchTimingInfo {
  return isObject(value) && ['fetchStart', 'dnsStart', 'dnsEnd', 'connectStart', 'connectEnd', 'tlsStart', 'requestStart', 'responseStart', 'responseEnd']
    .every(phase => typeof value[phase] === 'number');
}

/**
 * Whether a value is the request of a BiDi network event
 *
 * @param value `request` of a BiDi network event
 */
function isBidiRequestData(value: unknown): value is BidiRequestData {
  return isObject(value) && typeof value['request'] === 'string' && typeof value['url'] === 'string' && typeof value['method'] === 'string'
    && isBidiHeaderList(value['headers']) && typeof value['destination'] === 'string'
    && (value['initiatorType'] === null || typeof value['initiatorType'] === 'string') && isBidiFetchTimingInfo(value['timings']);
}

/**
 * Whether a value is the response of a BiDi network event
 *
 * @param value `response` of a BiDi network event
 */
function isBidiResponseData(value: unknown): value is BidiResponseData {
  return isObject(value) && typeof value['url'] === 'string' && typeof value['protocol'] === 'string' && typeof value['status'] === 'number'
    && typeof value['statusText'] === 'string' && typeof value['fromCache'] === 'boolean' && isBidiHeaderList(value['headers'])
    && typeof value['mimeType'] === 'string' && typeof value['bytesReceived'] === 'number';
}

/**
 * Whether a value holds the parameters every BiDi network event shares, so it can be translated
 *
 * @param value parameters of a BiDi event as received from the WebSocket
 */
export function isBidiNetworkParameters(value: unknown): value is BidiNetworkParameters {
  return isObject(value) && (value['context'] === null || typeof value['context'] === 'string') && typeof value['redirectCount'] === 'number'
    && typeof value['timestamp'] === 'number' && isBidiRequestData(value['request']);
}

/**
 * Whether a value holds the parameters of `network.responseStarted` or `network.responseCompleted`
 *
 * @param value parameters of a BiDi event as received from the WebSocket
 */
export function isBidiResponseParameters(value: unknown): value is BidiResponseParameters {
  return isBidiNetworkParameters(value) && 'response' in value && isBidiResponseData(value.response);
}

/**
 * Whether a value holds the parameters of `network.fetchError`
 *
 * @param value parameters of a BiDi event as received from the WebSocket
 */
export function isBidiFetchErrorParameters(value: unknown): value is BidiFetchErrorParameters {
  return isBidiNetworkParameters(value) && 'errorText' in value && typeof value.errorText === 'string';
}
