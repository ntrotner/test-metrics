import vm from 'node:vm';
import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import type CDP from 'chrome-remote-interface';
import {
  metricUnit,
  type Metric,
} from '@test-metrics/core';
import {
  ChromiumCDPFixture,
} from '../../chromium.client.fixture';
import {
  nativeChromiumObservers,
} from '..';

const resourceEntry = (overrides: Record<string, unknown> = {}) => ({
  name: 'https://example.com/app.js',
  initiatorType: 'script',
  nextHopProtocol: 'h2',
  startTime: 100,
  fetchStart: 105,
  redirectStart: 0,
  redirectEnd: 0,
  domainLookupStart: 105,
  domainLookupEnd: 115,
  connectStart: 115,
  connectEnd: 145,
  secureConnectionStart: 125,
  requestStart: 150,
  responseStart: 205,
  responseEnd: 255,
  transferSize: 1300,
  encodedBodySize: 1000,
  decodedBodySize: 4000,
  ...overrides,
});

const hiddenEntry = resourceEntry({
  name: 'https://cdn.example.org/font.woff2',
  nextHopProtocol: '',
  domainLookupStart: 0,
  domainLookupEnd: 0,
  connectStart: 0,
  connectEnd: 0,
  secureConnectionStart: 0,
  requestStart: 0,
  responseStart: 0,
  transferSize: 0,
  encodedBodySize: 0,
  decodedBodySize: 0,
});

const cachedEntry = resourceEntry({
  name: 'https://example.com/style.css',
  initiatorType: 'link',
  transferSize: 0,
});

describe('Resource timing observer', () => {
  let mockClient: ChromiumCDPFixture;
  let client: CDP.Client;

  /**
   * Answer Runtime.evaluate by running the expression against a fake performance API
   */
  const evaluateWith = (entries: Array<Record<string, unknown>>, setResourceTimingBufferSize = vi.fn()) => {
    mockClient.send.mockImplementation((_command: string, parameters: {expression: string}, callback: (error: boolean, response: unknown) => void) => {
      const value: unknown = vm.runInNewContext(parameters.expression, {
        performance: {setResourceTimingBufferSize, getEntriesByType: () => entries},
      });
      callback(false, {result: {type: 'object', value: structuredClone(value)}});
    });
  };

  beforeEach(() => {
    mockClient = new ChromiumCDPFixture();
    client = mockClient.client;
  });

  it('should only evaluate in the page without enabling any domain', async () => {
    const observer = new nativeChromiumObservers.resourceTiming();
    evaluateWith([]);

    await observer.onStart({}, client);
    await observer.onSampling({}, client);
    await observer.onStop({}, client);

    expect(observer.plugins).toStrictEqual([]);
    expect(observer.capabilities).toStrictEqual(['evaluate']);
    expect(mockClient.send.mock.calls.map((call: unknown[]) => call[0])).toStrictEqual(['Runtime.evaluate', 'Runtime.evaluate', 'Runtime.evaluate']);
    expect(mockClient.send.mock.calls[0]?.[1]).toStrictEqual(expect.objectContaining({returnByValue: true}));
  });

  it('should break down the phases of each resource and aggregate them', async () => {
    const observer = new nativeChromiumObservers.resourceTiming();
    const accumulator: Metric = {};
    evaluateWith([resourceEntry(), hiddenEntry, cachedEntry]);

    await observer.onStop(accumulator, client);

    const {resourceTimings, ...aggregates} = accumulator;
    expect(resourceTimings).toStrictEqual([{
      name: 'https://example.com/app.js',
      initiatorType: 'script',
      nextHopProtocol: 'h2',
      transferSize: 1300,
      encodedBodySize: 1000,
      decodedBodySize: 4000,
      dnsTime: 10,
      tcpTime: 30,
      tlsTime: 20,
      requestTime: 55,
      responseTime: 50,
      redirectTime: 0,
      blockedTime: 5,
      cached: false,
      timingHidden: false,
    }, expect.objectContaining({
      nextHopProtocol: '', dnsTime: 0, tcpTime: 0, tlsTime: 0, requestTime: 0, responseTime: 0, cached: false, timingHidden: true,
    }), expect.objectContaining({cached: true, timingHidden: false})]);
    expect(aggregates).toStrictEqual({
      totalResources: 3,
      totalTransferSize: 1300,
      totalEncodedBodySize: 2000,
      totalDecodedBodySize: 8000,
      totalDnsTime: 20,
      totalTcpTime: 60,
      totalTlsTime: 40,
      totalRequestTime: 110,
      totalResponseTime: 100,
      totalRedirectTime: 0,
      totalBlockedTime: 15,
      cacheHits: 1,
      timingHiddenResources: 1,
    });
  });

  it('should omit the details when includeDetails is false', async () => {
    const observer = new nativeChromiumObservers.resourceTiming({includeDetails: false});
    const accumulator: Metric = {};
    evaluateWith([resourceEntry()]);

    await observer.onSampling(accumulator, client);

    expect(accumulator).not.toHaveProperty('resourceTimings');
    expect(accumulator['totalResources']).toStrictEqual(1);
  });

  it('should write zero aggregates for an empty buffer', async () => {
    const observer = new nativeChromiumObservers.resourceTiming();
    const accumulator: Metric = {};
    evaluateWith([]);

    await observer.onStop(accumulator, client);

    const {resourceTimings, ...aggregates} = accumulator;
    expect(resourceTimings).toStrictEqual([]);
    expect(Object.values(aggregates).every(value => value === 0)).toBe(true);
  });

  it('should increase the buffer size of the page', async () => {
    const setResourceTimingBufferSize = vi.fn();
    evaluateWith([], setResourceTimingBufferSize);

    await new nativeChromiumObservers.resourceTiming().onStop({}, client);
    await new nativeChromiumObservers.resourceTiming({bufferSize: 1000}).onStop({}, client);
    await new nativeChromiumObservers.resourceTiming({bufferSize: Number.NaN}).onStop({}, client);

    expect(setResourceTimingBufferSize.mock.calls).toStrictEqual([[500], [1000], [500]]);
  });

  it.each([
    ['an error', true, {result: {type: 'object', value: {totalResources: 1}}}],
    ['a non-object result', false, {result: {type: 'undefined'}}],
    ['a null result', false, {result: {type: 'object', subtype: 'null', value: null}}],
    ['no response', false, undefined],
  ])('should leave the accumulator unchanged on %s', async (_, error, response) => {
    const observer = new nativeChromiumObservers.resourceTiming();
    const accumulator: Metric = {existing: 1};
    mockClient.send.mockImplementation((_command: string, _parameters: unknown, callback: (error: boolean, response: unknown) => void) => {
      callback(error, response);
    });

    await observer.onStop(accumulator, client);

    expect(accumulator).toStrictEqual({existing: 1});
  });

  it('should report the phase totals in milliseconds', () => {
    for (const metric of ['totalDnsTime', 'totalTcpTime', 'totalTlsTime', 'totalRequestTime', 'totalResponseTime', 'totalRedirectTime', 'totalBlockedTime']) {
      expect(metricUnit(metric)).toStrictEqual('ms');
    }

    expect(metricUnit('totalTransferSize')).toStrictEqual('bytes');
  });

  it('should only copy the known metrics of their type from the page', async () => {
    const value: unknown = JSON.parse(`{
      "__proto__": {"polluted": 1},
      "</script>": 5,
      "totalResources": 1,
      "cacheHits": "1",
      "resourceTimings": [{"__proto__": {"polluted": 1}, "</script>": 5, "name": "app.js", "transferSize": "1", "dnsTime": 4, "cached": true, "timingHidden": "no"}]
    }`);
    mockClient.send.mockImplementation((_command: string, _parameters: unknown, callback: (error: boolean, response: unknown) => void) => {
      callback(false, {result: {type: 'object', value}});
    });
    const accumulator: Metric = {};

    await new nativeChromiumObservers.resourceTiming().onStop(accumulator, client);

    expect(accumulator).toStrictEqual({totalResources: 1, resourceTimings: [{name: 'app.js', dnsTime: 4, cached: true}]});
    expect(Object.getPrototypeOf(accumulator)).toBe(Object.prototype);
  });
});
