/* eslint-disable @typescript-eslint/naming-convention -- mirrors the CDP network events */
import {
  afterEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import {
  Logger,
} from '@test-metrics/core';
import {
  emptyBidiNetworkState,
  translateBidiNetworkEvent,
} from '.';

const noTimings = {
  timeOrigin: 0, requestTime: 0, redirectStart: 0, redirectEnd: 0, fetchStart: 0, dnsStart: 0, dnsEnd: 0,
  connectStart: 0, connectEnd: 0, tlsStart: 0, requestStart: 0, responseStart: 0, responseEnd: 0,
};

/**
 * Parameters of a BiDi network event as Firefox sends them
 */
function bidiEvent(requestId: string, url: string, extra: Record<string, unknown> = {}) {
  return {
    context: 'context-1',
    isBlocked: false,
    navigation: null,
    redirectCount: 0,
    timestamp: 1_766_000_000_000,
    request: {
      request: requestId,
      url,
      method: 'GET',
      headers: [{name: 'accept', value: {type: 'string', value: 'text/html'}}, {name: 'x-bytes', value: {type: 'base64', value: 'aGk='}}],
      cookies: [],
      headersSize: 0,
      bodySize: null,
      destination: 'document',
      initiatorType: null,
      timings: noTimings,
    },
    ...extra,
  };
}

/**
 * Response of a BiDi network event as Firefox sends it
 */
function response(url: string, status: number, extra: Record<string, unknown> = {}) {
  return {
    url,
    protocol: 'h2',
    status,
    statusText: status === 200 ? 'OK' : 'Found',
    fromCache: false,
    headers: [{name: 'content-type', value: {type: 'string', value: 'text/javascript'}}],
    mimeType: 'text/javascript',
    bytesReceived: 100,
    headersSize: 50,
    bodySize: 50,
    content: {size: 50},
    ...extra,
  };
}

/**
 * Translate BiDi events in order, passing the state on, as a session does
 */
function translateAll(events: Array<[method: string, parameters: unknown]>) {
  let state = emptyBidiNetworkState;
  const translated = [];
  for (const [method, parameters] of events) {
    const translation = translateBidiNetworkEvent(method, parameters, state);
    state = translation.state;
    translated.push(translation.event);
  }

  return {events: translated, state};
}

describe('bidi network helpers', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should translate beforeRequestSent to requestWillBeSent with flat headers and seconds', () => {
    const {event} = translateBidiNetworkEvent('network.beforeRequestSent', bidiEvent('7', 'https://shop.com/'), emptyBidiNetworkState);

    expect(event).toStrictEqual({
      method: 'Network.requestWillBeSent',
      parameters: {
        requestId: '7',
        loaderId: '',
        documentURL: 'https://shop.com/',
        request: {
          url: 'https://shop.com/', method: 'GET', headers: {accept: 'text/html', 'x-bytes': 'hi'}, initialPriority: 'Medium', referrerPolicy: 'strict-origin-when-cross-origin',
        },
        timestamp: 1_766_000_000,
        wallTime: 1_766_000_000,
        initiator: {type: 'other'},
        redirectHasExtraInfo: false,
        type: 'Document',
      },
    });
  });

  it('should translate responseStarted to responseReceived with the timing in offsets of the request start', () => {
    const timings = {
      ...noTimings, timeOrigin: 500, fetchStart: 1000, dnsStart: 1002, dnsEnd: 1005, connectStart: 1005, connectEnd: 1020, tlsStart: 1010, requestStart: 1021, responseStart: 1050,
    };
    const parameters = bidiEvent('7', 'https://shop.com/app.js', {
      request: {...bidiEvent('7', 'https://shop.com/app.js').request, destination: 'script', timings},
      response: response('https://shop.com/app.js', 200, {fromCache: false, bytesReceived: 4000}),
    });

    const {event} = translateBidiNetworkEvent('network.responseStarted', parameters, emptyBidiNetworkState);

    expect(event).toStrictEqual({
      method: 'Network.responseReceived',
      parameters: {
        requestId: '7',
        loaderId: '',
        timestamp: 1_766_000_000,
        type: 'Script',
        hasExtraInfo: false,
        response: {
          url: 'https://shop.com/app.js',
          status: 200,
          statusText: 'OK',
          headers: {'content-type': 'text/javascript'},
          mimeType: 'text/javascript',
          charset: '',
          connectionReused: false,
          connectionId: 0,
          encodedDataLength: 4000,
          protocol: 'h2',
          securityState: 'unknown',
          fromDiskCache: false,
          timing: {
            requestTime: 1_765_999_999.95,
            proxyStart: -1,
            proxyEnd: -1,
            dnsStart: 2,
            dnsEnd: 5,
            connectStart: 5,
            connectEnd: 20,
            sslStart: 10,
            sslEnd: 20,
            workerStart: -1,
            workerReady: -1,
            workerFetchStart: -1,
            workerRespondWithSettled: -1,
            sendStart: 21,
            sendEnd: 21,
            pushStart: 0,
            pushEnd: 0,
            receiveHeadersStart: 50,
            receiveHeadersEnd: 50,
          },
        },
      },
    });
  });

  it('should leave out the timing of a request whose phases Firefox did not report', () => {
    const parameters = bidiEvent('7', 'https://shop.com/', {response: response('https://shop.com/', 200)});

    const {event} = translateBidiNetworkEvent('network.responseStarted', parameters, emptyBidiNetworkState);

    expect(event?.parameters).not.toHaveProperty('response.timing');
  });

  it('should translate responseCompleted to loadingFinished, with no transferred bytes for a cached response', () => {
    const fromNetwork = bidiEvent('7', 'https://shop.com/', {response: response('https://shop.com/', 200, {bytesReceived: 5000}), timestamp: 1_766_000_001_500});
    const fromCache = bidiEvent('8', 'https://shop.com/logo.png', {response: response('https://shop.com/logo.png', 200, {fromCache: true, bytesReceived: 900})});

    expect([
      translateBidiNetworkEvent('network.responseCompleted', fromNetwork, emptyBidiNetworkState).event,
      translateBidiNetworkEvent('network.responseCompleted', fromCache, emptyBidiNetworkState).event,
    ]).toStrictEqual([
      {method: 'Network.loadingFinished', parameters: {requestId: '7', timestamp: 1_766_000_001.5, encodedDataLength: 5000}},
      {method: 'Network.loadingFinished', parameters: {requestId: '8', timestamp: 1_766_000_000, encodedDataLength: 0}},
    ]);
  });

  it('should carry the response of a redirect as redirectResponse of the next request with the same id', () => {
    const redirect = response('https://shop.com/login', 302, {headers: [{name: 'location', value: {type: 'string', value: '/home'}}], bytesReceived: 120});

    const {events, state} = translateAll([
      ['network.beforeRequestSent', bidiEvent('1', 'https://shop.com/login')],
      ['network.responseStarted', bidiEvent('1', 'https://shop.com/login', {response: redirect})],
      ['network.responseCompleted', bidiEvent('1', 'https://shop.com/login', {response: redirect})],
      ['network.beforeRequestSent', bidiEvent('1', 'https://shop.com/home', {redirectCount: 1})],
    ]);

    expect({
      methods: events.map(event => event?.method),
      redirectResponse: events[3]?.parameters,
      pendingRedirects: state.redirects.size,
    }).toMatchObject({
      methods: ['Network.requestWillBeSent', undefined, undefined, 'Network.requestWillBeSent'],
      redirectResponse: {
        request: {url: 'https://shop.com/home'},
        documentURL: 'https://shop.com/home',
        redirectResponse: {
          url: 'https://shop.com/login', status: 302, statusText: 'Found', headers: {location: '/home'}, encodedDataLength: 120,
        },
      },
      pendingRedirects: 0,
    });
  });

  it('should translate fetchError to loadingFailed and keep the document of the context for later requests', () => {
    const fetchRequest = {...bidiEvent('2', 'https://cdn.ads.net/ad.js').request, destination: '', initiatorType: 'fetch'};
    const {events} = translateAll([
      ['network.beforeRequestSent', bidiEvent('1', 'https://shop.com/')],
      ['network.beforeRequestSent', bidiEvent('2', 'https://cdn.ads.net/ad.js', {request: fetchRequest})],
      ['network.fetchError', bidiEvent('2', 'https://cdn.ads.net/ad.js', {request: fetchRequest, errorText: 'NS_ERROR_CONNECTION_REFUSED', timestamp: 1_766_000_000_250})],
    ]);

    expect(events.slice(1)).toMatchObject([
      {method: 'Network.requestWillBeSent', parameters: {documentURL: 'https://shop.com/', type: 'Fetch'}},
      {
        method: 'Network.loadingFailed',
        parameters: {
          requestId: '2', timestamp: 1_766_000_000.25, type: 'Fetch', errorText: 'NS_ERROR_CONNECTION_REFUSED',
        },
      },
    ]);
  });

  it('should ignore and log a malformed payload, and ignore network events it does not translate', () => {
    const warning = vi.spyOn(Logger, 'warning').mockImplementation(() => {});

    const {events, state} = translateAll([
      ['network.responseStarted', {request: {request: '1'}}],
      ['network.beforeRequestSent', null],
      ['network.authRequired', bidiEvent('1', 'https://shop.com/')],
    ]);

    expect({events, state, warnings: warning.mock.calls.map(([message]) => message)}).toStrictEqual({
      events: [undefined, undefined, undefined],
      state: emptyBidiNetworkState,
      warnings: ['Ignored a malformed BiDi event network.responseStarted', 'Ignored a malformed BiDi event network.beforeRequestSent'],
    });
  });
});
