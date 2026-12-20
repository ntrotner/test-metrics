/* eslint-disable @typescript-eslint/naming-convention -- mirrors the CDP client and its network events */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';
import {
  isHar,
} from '@test-metrics/core';
import {
  emptyBidiNetworkState,
  translateBidiNetworkEvent,
} from '../../../../helpers/network/bidi-network';
import {
  ChromiumCDPFixture,
} from '../../chromium.client.fixture';
import {
  nativeChromiumObservers,
} from '..';

type Listener = (event: any) => void;

/**
 * Client whose Network events can be emitted
 */
function createClient() {
  const listeners: Record<string, Listener> = {};
  const subscribe = (event: string) => (listener: Listener) => {
    listeners[event] = listener;
    return () => {};
  };

  const client = new ChromiumCDPFixture();
  client.Network.requestWillBeSent.mockImplementation(subscribe('requestWillBeSent'));
  client.Network.responseReceived.mockImplementation(subscribe('responseReceived'));
  client.Network.loadingFinished.mockImplementation(subscribe('loadingFinished'));
  client.Network.loadingFailed.mockImplementation(subscribe('loadingFailed'));

  const emit = (event: string, parameters: unknown) => {
    listeners[event]!(parameters);
  };

  return {
    cdp: client.client,
    client,
    emit,
    request(requestId: string, url: string, type: string, wallTime: number, extra: Record<string, unknown> = {}) {
      emit('requestWillBeSent', {
        requestId, type, documentURL: 'https://shop.com/', wallTime, timestamp: wallTime - 1000, request: {url, method: 'GET', headers: {}}, ...extra,
      });
    },
    respond(requestId: string, url: string, status = 200, extra: Record<string, unknown> = {}) {
      emit('responseReceived', {
        requestId, response: {
          url, status, statusText: 'OK', headers: {}, mimeType: 'text/plain', protocol: 'h2', ...extra,
        },
      });
    },
    finish(requestId: string, encodedDataLength: number, timestamp: number) {
      emit('loadingFinished', {requestId, encodedDataLength, timestamp});
    },
    fail(requestId: string, timestamp: number) {
      emit('loadingFailed', {requestId, errorText: 'net::ERR_FAILED', timestamp});
    },
  };
}

/**
 * BiDi network event of Firefox, in the context of `https://shop.com/`, `wallTime` in seconds
 */
function bidiEvent(requestId: string, url: string, wallTime: number, extra: {destination?: string; redirectCount?: number; response?: Record<string, unknown>; errorText?: string} = {}) {
  const timings = Object.fromEntries(['fetchStart', 'dnsStart', 'dnsEnd', 'connectStart', 'connectEnd', 'tlsStart', 'requestStart', 'responseStart', 'responseEnd'].map(phase => [phase, 0]));
  return {
    context: 'context-1',
    redirectCount: extra.redirectCount ?? 0,
    timestamp: wallTime * 1000,
    request: {
      request: requestId, url, method: 'GET', headers: [], destination: extra.destination ?? 'document', initiatorType: null, timings,
    },
    ...(extra.response ? {response: extra.response} : {}),
    ...(extra.errorText ? {errorText: extra.errorText} : {}),
  };
}

/**
 * BiDi response with the defaults of the CDP responses of `createClient`
 */
function bidiResponse(url: string, status: number, bytesReceived: number, fromCache = false) {
  return {
    url, protocol: 'h2', status, statusText: status === 200 ? 'OK' : 'Found', fromCache, headers: [], mimeType: 'text/plain', bytesReceived,
  };
}

/**
 * Translate BiDi events to CDP and emit them on a client, as the BiDi session of Firefox does
 */
function emitBidi(page: ReturnType<typeof createClient>, events: Array<[method: string, parameters: unknown]>) {
  let state = emptyBidiNetworkState;
  for (const [method, parameters] of events) {
    const translation = translateBidiNetworkEvent(method, parameters, state);
    state = translation.state;
    if (translation.event) {
      page.emit(translation.event.method.replace('Network.', ''), translation.event.parameters);
    }
  }
}

/**
 * What the HAR of a client says about each request, without its times
 */
function harRequests(harFile: unknown) {
  const har: unknown = JSON.parse(fs.readFileSync(String(harFile), 'utf8'));
  if (!isHar(har)) {
    return [];
  }

  return har.log.entries.map(entry => ({
    url: entry.request.url,
    status: entry.response.status,
    redirectURL: entry.response.redirectURL,
    error: entry.response._error,
    resourceType: entry._resourceType,
    transferSize: entry._transferSize,
  }));
}

describe('Network activity observer', () => {
  let outputDir: string;

  beforeEach(() => {
    outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'network-activity-'));
  });

  afterEach(() => {
    fs.rmSync(outputDir, {recursive: true, force: true});
  });

  it('should subscribe every new client, e.g. of the next test', async () => {
    const observer = new nativeChromiumObservers.networkActivity();
    const first = createClient();
    const second = createClient();

    await observer.onStart({}, first.cdp);
    await observer.onSampling({}, first.cdp);
    await observer.onStart({}, second.cdp);

    expect(first.client.Network.requestWillBeSent).toHaveBeenCalledTimes(1);
    expect(second.client.Network.requestWillBeSent).toHaveBeenCalledTimes(1);
  });

  it('should break the transfer down by resource type and third parties', async () => {
    const observer = new nativeChromiumObservers.networkActivity();
    const page = createClient();
    const accumulator: Record<string, string | number> = {};

    await observer.onStart({}, page.cdp);
    page.request('1', 'https://www.shop.com/', 'Document', 2000);
    page.respond('1', 'https://www.shop.com/');
    page.finish('1', 5000, 1001);
    page.request('2', 'https://cdn.ads.net/ad.js', 'Script', 2000.1);
    page.respond('2', 'https://cdn.ads.net/ad.js');
    page.finish('2', 3000, 1001);
    page.request('3', 'https://shop.com/logo.png', 'Image', 2000.2);
    page.respond('3', 'https://shop.com/logo.png', 200, {fromDiskCache: true});
    page.finish('3', 0, 1001);
    page.request('4', 'https://shop.com/ping', 'Ping', 2000.3);
    page.fail('4', 1001);
    await observer.onStop(accumulator, page.cdp);

    expect(accumulator).toStrictEqual(expect.objectContaining({
      totalNetworkRequests: 3,
      totalNetworkDocumentRequests: 1,
      totalNetworkDocumentTransferSize: 5000,
      totalNetworkScriptRequests: 1,
      totalNetworkScriptTransferSize: 3000,
      totalNetworkImageRequests: 1,
      totalNetworkImageTransferSize: 0,
      totalNetworkOtherRequests: 1,
      totalNetworkThirdPartyRequests: 1,
      totalNetworkThirdPartyTransferSize: 3000,
    }));
    expect(accumulator).not.toHaveProperty('harFile');

    const withHosts = new nativeChromiumObservers.networkActivity({firstPartyHosts: ['*.ads.net']});
    const other = createClient();
    const hosts: Record<string, string | number> = {};
    await withHosts.onStart({}, other.cdp);
    other.request('1', 'https://cdn.ads.net/ad.js', 'Script', 2000);
    other.request('2', 'https://shop.com/', 'Document', 2000);
    await withHosts.onStop(hosts, other.cdp);
    expect(hosts).toStrictEqual(expect.objectContaining({totalNetworkThirdPartyRequests: 1}));
  });

  it('should write the requests since the start into a HAR file, with redirects as separate entries', async () => {
    const observer = new nativeChromiumObservers.networkActivity({har: {outputDir: path.join(outputDir, 'har'), filePrefix: 'step', urlFilter: '*shop.com*'}});
    const page = createClient();
    const accumulator: Record<string, string | number> = {};

    await observer.onStart({}, page.cdp);
    // Before the start of the step
    page.request('0', 'https://shop.com/old', 'Document', 1);
    await observer.onStart({}, page.cdp);
    const now = Date.now() / 1000;
    page.request('1', 'https://shop.com/login', 'Document', now);
    page.request('1', 'https://shop.com/home', 'Document', now + 0.1, {
      redirectResponse: {
        url: 'https://shop.com/login', status: 302, statusText: 'Found', headers: {}, encodedDataLength: 100,
      },
    });
    page.respond('1', 'https://shop.com/home');
    page.finish('1', 4000, now - 999);
    page.request('2', 'https://tracker.io/t.js', 'Script', now + 0.2);
    await observer.onStop(accumulator, page.cdp);

    expect(String(accumulator['harFile'])).toMatch(/har\/step-.*-1\.har$/);
    const har: unknown = JSON.parse(fs.readFileSync(String(accumulator['harFile']), 'utf8'));
    expect(har).toMatchObject({
      log: {
        pages: [{title: 'https://shop.com/login'}],
        entries: [
          {request: {url: 'https://shop.com/login'}, response: {status: 302, redirectURL: 'https://shop.com/home'}},
          {request: {url: 'https://shop.com/home'}, response: {status: 200, redirectURL: ''}, _transferSize: 4000},
        ],
      },
    });
  });

  it('should report the same totals and HAR for BiDi events translated to CDP as for the CDP events of Chromium', async () => {
    const chromiumObserver = new nativeChromiumObservers.networkActivity({har: {outputDir, filePrefix: 'chromium'}});
    const firefoxObserver = new nativeChromiumObservers.networkActivity({har: {outputDir, filePrefix: 'firefox'}});
    const chromium = createClient();
    const firefox = createClient();
    const chromiumMetrics: Record<string, string | number> = {};
    const firefoxMetrics: Record<string, string | number> = {};
    await chromiumObserver.onStart({}, chromium.cdp);
    await firefoxObserver.onStart({}, firefox.cdp);
    const now = Date.now() / 1000;

    chromium.request('1', 'https://shop.com/login', 'Document', now);
    chromium.request('1', 'https://shop.com/home', 'Document', now + 0.1, {
      redirectResponse: {
        url: 'https://shop.com/login', status: 302, statusText: 'Found', headers: {}, encodedDataLength: 100,
      },
    });
    chromium.respond('1', 'https://shop.com/home');
    chromium.finish('1', 5000, now + 0.2);
    chromium.request('2', 'https://cdn.ads.net/ad.js', 'Script', now + 0.3);
    chromium.respond('2', 'https://cdn.ads.net/ad.js');
    chromium.finish('2', 3000, now + 0.4);
    chromium.request('3', 'https://shop.com/logo.png', 'Image', now + 0.5);
    chromium.respond('3', 'https://shop.com/logo.png', 200, {fromDiskCache: true});
    chromium.finish('3', 0, now + 0.6);
    chromium.request('4', 'https://shop.com/ping', 'Other', now + 0.7);
    chromium.fail('4', now + 0.8);

    const redirect = bidiResponse('https://shop.com/login', 302, 100);
    emitBidi(firefox, [
      ['network.beforeRequestSent', bidiEvent('1', 'https://shop.com/login', now)],
      ['network.responseStarted', bidiEvent('1', 'https://shop.com/login', now + 0.05, {response: redirect})],
      ['network.responseCompleted', bidiEvent('1', 'https://shop.com/login', now + 0.05, {response: redirect})],
      ['network.beforeRequestSent', bidiEvent('1', 'https://shop.com/home', now + 0.1, {redirectCount: 1})],
      ['network.responseStarted', bidiEvent('1', 'https://shop.com/home', now + 0.15, {response: bidiResponse('https://shop.com/home', 200, 5000)})],
      ['network.responseCompleted', bidiEvent('1', 'https://shop.com/home', now + 0.2, {response: bidiResponse('https://shop.com/home', 200, 5000)})],
      ['network.beforeRequestSent', bidiEvent('2', 'https://cdn.ads.net/ad.js', now + 0.3, {destination: 'script'})],
      ['network.responseStarted', bidiEvent('2', 'https://cdn.ads.net/ad.js', now + 0.35, {destination: 'script', response: bidiResponse('https://cdn.ads.net/ad.js', 200, 3000)})],
      ['network.responseCompleted', bidiEvent('2', 'https://cdn.ads.net/ad.js', now + 0.4, {destination: 'script', response: bidiResponse('https://cdn.ads.net/ad.js', 200, 3000)})],
      ['network.beforeRequestSent', bidiEvent('3', 'https://shop.com/logo.png', now + 0.5, {destination: 'image'})],
      ['network.responseStarted', bidiEvent('3', 'https://shop.com/logo.png', now + 0.55, {destination: 'image', response: bidiResponse('https://shop.com/logo.png', 200, 900, true)})],
      ['network.responseCompleted', bidiEvent('3', 'https://shop.com/logo.png', now + 0.6, {destination: 'image', response: bidiResponse('https://shop.com/logo.png', 200, 900, true)})],
      ['network.beforeRequestSent', bidiEvent('4', 'https://shop.com/ping', now + 0.7, {destination: ''})],
      ['network.fetchError', bidiEvent('4', 'https://shop.com/ping', now + 0.8, {destination: '', errorText: 'net::ERR_FAILED'})],
    ]);
    await chromiumObserver.onStop(chromiumMetrics, chromium.cdp);
    await firefoxObserver.onStop(firefoxMetrics, firefox.cdp);

    // Durations and activity timestamps come from the clock of the observer, not from the events
    const {
      harFile: chromiumHar, totalNetworkDuration: _chromiumDuration, networkActivities: _chromiumActivities, ...chromiumTotals
    } = chromiumMetrics;
    const {
      harFile: firefoxHar, totalNetworkDuration: _firefoxDuration, networkActivities: _firefoxActivities, ...firefoxTotals
    } = firefoxMetrics;
    expect({totals: firefoxTotals, har: harRequests(firefoxHar)}).toStrictEqual({totals: chromiumTotals, har: harRequests(chromiumHar)});
    expect(firefoxTotals).toMatchObject({
      totalNetworkRequests: 3, totalNetworkTransferSize: 8000, totalNetworkDocumentRequests: 2, totalNetworkThirdPartyRequests: 1, totalNetworkOtherRequests: 1,
    });
  });
});
