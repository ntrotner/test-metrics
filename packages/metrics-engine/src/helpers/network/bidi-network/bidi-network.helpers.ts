import {
  Buffer,
} from 'node:buffer';
import type Protocol from 'devtools-protocol/types/protocol';
import {
  Logger,
  millisecondsPerSecond,
} from '@test-metrics/core';
import {
  defaultReferrerPolicy,
  defaultRequestPriority,
  redirectStatuses,
  resourceTypesByDestination,
  resourceTypesByInitiator,
} from './bidi-network.consts';
import {
  isBidiFetchErrorParameters,
  isBidiNetworkParameters,
  isBidiResponseParameters,
} from './bidi-network.guards';
import {
  type BidiFetchErrorParameters,
  type BidiFetchTimingInfo,
  type BidiHeader,
  type BidiNetworkParameters,
  type BidiNetworkState,
  type BidiNetworkTranslation,
  type BidiRequestData,
  type BidiResponseParameters,
} from './bidi-network.interfaces';

/**
 * Offset of a phase that did not happen, in CDP and in BiDi
 */
const notApplicable = -1;

/**
 * Headers as CDP reports them, one string per name
 *
 * @param headers headers of a BiDi request or response
 */
function flattenHeaders(headers: BidiHeader[]): Protocol.Network.Headers {
  return Object.fromEntries(headers.map(({name, value}) => [name, value.type === 'base64' ? Buffer.from(value.value, 'base64').toString() : value.value]));
}

/**
 * CDP resource type of a BiDi request, by its destination, else by its initiator, else `Other`
 *
 * @param request request of a BiDi network event
 */
function resourceTypeOf(request: BidiRequestData): Protocol.Network.ResourceType {
  return resourceTypesByDestination.get(request.destination) ?? resourceTypesByInitiator.get(request.initiatorType ?? '') ?? 'Other';
}

/**
 * Monotonic time of a BiDi event in seconds, as CDP reports it. BiDi only has the wall time, which serves as both.
 *
 * @param event parameters of a BiDi network event
 */
function secondsOf(event: BidiNetworkParameters): number {
  return event.timestamp / millisecondsPerSecond;
}

/**
 * Timing of a request in milliseconds after its fetch start, undefined if Firefox did not report the phases.
 * Approximate: BiDi has no proxy, worker or push phases, and sending ends when it starts.
 *
 * @param timings phases of the BiDi request
 * @param eventTimestamp wall time in milliseconds of the event
 * @param eventPhase phase of the timings at which the event fired, e.g. `responseStart` for `network.responseStarted`
 */
function resourceTimingOf(timings: BidiFetchTimingInfo, eventTimestamp: number, eventPhase: number): Protocol.Network.ResourceTiming | undefined {
  if (timings.fetchStart <= 0 || timings.requestStart <= 0 || timings.responseStart <= 0) {
    return undefined;
  }

  const offset = (phase: number): number => phase > 0 ? phase - timings.fetchStart : notApplicable;
  return {
    requestTime: (eventTimestamp - offset(eventPhase)) / millisecondsPerSecond,
    proxyStart: notApplicable,
    proxyEnd: notApplicable,
    dnsStart: offset(timings.dnsStart),
    dnsEnd: offset(timings.dnsEnd),
    connectStart: offset(timings.connectStart),
    connectEnd: offset(timings.connectEnd),
    sslStart: offset(timings.tlsStart),
    sslEnd: timings.tlsStart > 0 ? offset(timings.connectEnd) : notApplicable,
    workerStart: notApplicable,
    workerReady: notApplicable,
    workerFetchStart: notApplicable,
    workerRespondWithSettled: notApplicable,
    sendStart: offset(timings.requestStart),
    sendEnd: offset(timings.requestStart),
    pushStart: 0,
    pushEnd: 0,
    receiveHeadersStart: offset(timings.responseStart),
    receiveHeadersEnd: offset(timings.responseStart),
  };
}

/**
 * Response of a BiDi event as CDP reports it, with no transferred bytes if it came from the cache
 *
 * @param event parameters of `network.responseStarted` or `network.responseCompleted`
 * @param eventPhase phase of the timings at which the event fired
 */
function responseOf(event: BidiResponseParameters, eventPhase: number): Protocol.Network.Response {
  const {response} = event;
  const timing = resourceTimingOf(event.request.timings, event.timestamp, eventPhase);
  return {
    url: response.url,
    status: response.status,
    statusText: response.statusText,
    headers: flattenHeaders(response.headers),
    mimeType: response.mimeType,
    charset: '',
    connectionReused: false,
    connectionId: 0,
    encodedDataLength: response.fromCache ? 0 : response.bytesReceived,
    protocol: response.protocol,
    securityState: 'unknown',
    fromDiskCache: response.fromCache,
    ...(timing === undefined ? {} : {timing}),
  };
}

/**
 * Translate `network.responseStarted`, whose headers arrived. A redirect has no response in CDP until the next request.
 *
 * @param event parameters of the BiDi event
 * @param state state of the events before
 */
function translateResponseStarted(event: BidiResponseParameters, state: BidiNetworkState): BidiNetworkTranslation {
  if (redirectStatuses.has(event.response.status)) {
    return {state};
  }

  return {
    state,
    event: {
      method: 'Network.responseReceived',
      parameters: {
        requestId: event.request.request,
        loaderId: '',
        timestamp: secondsOf(event),
        type: resourceTypeOf(event.request),
        hasExtraInfo: false,
        response: responseOf(event, event.request.timings.responseStart),
      },
    },
  };
}

/**
 * Translate `network.responseCompleted`, whose body arrived. A redirect keeps its response for the next request of its id.
 *
 * @param event parameters of the BiDi event
 * @param state state of the events before
 */
function translateResponseCompleted(event: BidiResponseParameters, state: BidiNetworkState): BidiNetworkTranslation {
  const {timings} = event.request;
  if (redirectStatuses.has(event.response.status)) {
    const response = responseOf(event, timings.responseEnd > 0 ? timings.responseEnd : timings.responseStart);
    return {state: {...state, redirects: new Map(state.redirects).set(event.request.request, response)}};
  }

  return {
    state,
    event: {
      method: 'Network.loadingFinished',
      parameters: {
        requestId: event.request.request,
        timestamp: secondsOf(event),
        encodedDataLength: event.response.fromCache ? 0 : event.response.bytesReceived,
      },
    },
  };
}

/**
 * Copy of a map without one key
 *
 * @param map map to copy
 * @param key key to leave out
 */
function withoutKey<Value>(map: ReadonlyMap<string, Value>, key: string): ReadonlyMap<string, Value> {
  const copy = new Map(map);
  copy.delete(key);
  return copy;
}

/**
 * Translate `network.fetchError`, a request that failed or was aborted
 *
 * @param event parameters of the BiDi event
 * @param state state of the events before
 */
function translateFetchError(event: BidiFetchErrorParameters, state: BidiNetworkState): BidiNetworkTranslation {
  return {
    state: {...state, redirects: withoutKey(state.redirects, event.request.request)},
    event: {
      method: 'Network.loadingFailed',
      parameters: {
        requestId: event.request.request,
        timestamp: secondsOf(event),
        type: resourceTypeOf(event.request),
        errorText: event.errorText,
      },
    },
  };
}

/**
 * Keep the state for a payload that does not match its method, which a newer or broken browser may send
 *
 * @param method method of the BiDi event
 * @param state state of the events before
 */
function ignoreMalformed(method: string, state: BidiNetworkState): BidiNetworkTranslation {
  Logger.warning(`Ignored a malformed BiDi event ${method}`);
  return {state};
}

/**
 * Translate `network.beforeRequestSent`, which starts a document of its context if it loads one
 *
 * @param event parameters of the BiDi event
 * @param state state of the events before
 */
function translateBeforeRequestSent(event: BidiNetworkParameters, state: BidiNetworkState): BidiNetworkTranslation {
  const type = resourceTypeOf(event.request);
  const seconds = secondsOf(event);
  const requestId = event.request.request;
  const redirectResponse = event.redirectCount > 0 ? state.redirects.get(requestId) : undefined;
  const nextState = {
    redirects: redirectResponse === undefined ? state.redirects : withoutKey(state.redirects, requestId),
    documents: event.context !== null && type === 'Document' ? new Map(state.documents).set(event.context, event.request.url) : state.documents,
  };
  return {
    state: nextState,
    event: {
      method: 'Network.requestWillBeSent',
      parameters: {
        requestId,
        loaderId: '',
        // eslint-disable-next-line @typescript-eslint/naming-convention -- field name of CDP
        documentURL: nextState.documents.get(event.context ?? '') ?? event.request.url,
        request: {
          url: event.request.url,
          method: event.request.method,
          headers: flattenHeaders(event.request.headers),
          initialPriority: defaultRequestPriority,
          referrerPolicy: defaultReferrerPolicy,
        },
        timestamp: seconds,
        wallTime: seconds,
        initiator: {type: 'other'},
        redirectHasExtraInfo: false,
        type,
        ...(redirectResponse === undefined ? {} : {redirectResponse}),
      },
    },
  };
}

/**
 * Translate a WebDriver BiDi network event of Firefox into the CDP network event Chromium sends at the same point,
 * so the `networkActivity` observer and its HAR export run unchanged. Without side effects: the caller keeps the state.
 *
 * @param method method of the BiDi event, e.g. `network.beforeRequestSent`
 * @param parameters parameters of the BiDi event, untrusted until checked
 * @param state state returned by the translation of the event before, `emptyBidiNetworkState` at first
 * @returns the CDP event, if any, and the state for the next event
 */
export function translateBidiNetworkEvent(method: string, parameters: unknown, state: BidiNetworkState): BidiNetworkTranslation {
  switch (method) {
    case 'network.beforeRequestSent': {
      return isBidiNetworkParameters(parameters) ? translateBeforeRequestSent(parameters, state) : ignoreMalformed(method, state);
    }

    case 'network.responseStarted': {
      return isBidiResponseParameters(parameters) ? translateResponseStarted(parameters, state) : ignoreMalformed(method, state);
    }

    case 'network.responseCompleted': {
      return isBidiResponseParameters(parameters) ? translateResponseCompleted(parameters, state) : ignoreMalformed(method, state);
    }

    case 'network.fetchError': {
      return isBidiFetchErrorParameters(parameters) ? translateFetchError(parameters, state) : ignoreMalformed(method, state);
    }

    default: {
      return {state};
    }
  }
}
