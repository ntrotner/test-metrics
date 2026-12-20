/* eslint-disable @typescript-eslint/naming-convention -- metric names contain the endpoint names chosen by the user */
import {
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import {
  classifyMetric,
} from '@test-metrics/presenters';
import {
  metricUnit,
  type RecordedRequest,
} from '@test-metrics/core';
import {
  ChromiumCDPFixture,
} from '../../chromium.client.fixture';
import {
  ChromiumSessionClient,
  createRecordingClient,
} from '../../chromium-session.client';
import {
  playwrightTargetType,
} from '../../chromium-session.consts';
import {
  registerRequestSource,
} from '../../../../helpers/network/request-source';
import {
  nativeChromiumObservers,
} from '..';

const request = (url: string, duration: number, extra: Partial<RecordedRequest> = {}): RecordedRequest => ({
  url, method: 'GET', status: 200, resourceType: 'fetch', startTime: 0, duration, failed: false, api: false, ...extra,
});

describe('Request timing observer', () => {
  it('should summarize the requests since the start of the step', async () => {
    const observer = new nativeChromiumObservers.requestTiming({endpoints: [{name: 'search', pattern: '*/api/search*'}], topSlowest: 2});
    const {client} = new ChromiumCDPFixture();
    const source = {requests: [request('https://shop.com/before', 9000)]};
    registerRequestSource(client, source);
    const start: Record<string, string | number> = {};
    const stop: Record<string, string | number> = {};

    await observer.onStart(start, client);
    source.requests.push(
      request('https://shop.com/api/search?q=a', 100, {timeToFirstByte: 40}),
      request('https://shop.com/api/search?q=b', 300, {timeToFirstByte: 80}),
      request('https://api.shop.com/users', 200, {api: true, resourceType: 'api'}),
      request('https://shop.com/blocked', 0, {failed: true, status: 0}),
    );
    await observer.onStop(stop, client);

    expect(observer.capabilities).toStrictEqual(['playwright']);
    expect(start).toStrictEqual(expect.objectContaining({requestCount: 0, requestDurationP95: 0, slowestRequests: '[]'}));
    expect(stop).toStrictEqual({
      requestCount: 4,
      requestFailedCount: 1,
      requestDurationP50: 200,
      requestDurationP95: 290,
      requestDurationMax: 300,
      requestTtfbP95: 78,
      apiRequestCount: 1,
      apiRequestDurationP95: 200,
      'requestDuration:search': 290,
      slowestRequests: JSON.stringify([
        {
          url: 'https://shop.com/api/search?q=b', method: 'GET', status: 200, resourceType: 'fetch', duration: 300,
        },
        {
          url: 'https://api.shop.com/users', method: 'GET', status: 200, resourceType: 'api', duration: 200,
        },
      ]),
    });
  });

  it('should leave out unknown values and do nothing without recorded requests', async () => {
    const observer = new nativeChromiumObservers.requestTiming();
    const {client} = new ChromiumCDPFixture();
    registerRequestSource(client, {requests: [request('https://shop.com', 50)]});
    const accumulator: Record<string, string | number> = {};
    const unknown = {};

    await observer.onSampling(accumulator, client);
    await observer.onStop(unknown, new ChromiumCDPFixture().client);

    expect(accumulator).not.toHaveProperty('requestTtfbP95');
    expect(accumulator['requestCount']).toBe(1);
    expect(unknown).toStrictEqual({});
  });

  it('should read the requests of the latest source registered for a client', async () => {
    const observer = new nativeChromiumObservers.requestTiming();
    const {client} = new ChromiumCDPFixture();
    registerRequestSource(client, {requests: [request('https://shop.com/old', 10)]});
    registerRequestSource(client, {requests: [request('https://shop.com/a', 10), request('https://shop.com/b', 30)]});
    const accumulator: Record<string, string | number> = {};

    await observer.onStop(accumulator, client);

    expect(accumulator).toMatchObject({requestCount: 2, requestDurationMax: 30});
  });

  it('should fail the commands of the recording target without unhandled rejections', async () => {
    const client = createRecordingClient();
    const callback = vi.fn();

    client.send('IO.close', callback);
    await expect(client.send('Runtime.evaluate')).rejects.toThrow('Runtime.evaluate is not available, the recording target has no page');
    expect(callback).toHaveBeenCalledWith(true, expect.any(Error));
  });

  it('should run observers of Playwright recordings only on the recording target', async () => {
    const developmentTools = new ChromiumSessionClient();
    const recordingClient = createRecordingClient();
    registerRequestSource(recordingClient, {requests: [request('https://shop.com', 50)]});
    developmentTools.addTarget({id: 'playwright', type: playwrightTargetType, url: ''}, recordingClient);
    const pageClient = new ChromiumCDPFixture();
    pageClient.send.mockImplementation((_method: string, _parameters: unknown, callback: (error: boolean, response: unknown) => void) => {
      callback(false, {
        result: {
          type: 'object', value: {
            largestContentfulPaint: 1, firstContentfulPaint: 1, cumulativeLayoutShift: 0, interactionToNextPaint: 0,
          },
        },
      });
    });
    developmentTools.addTarget({id: 'page-1', type: 'page', url: 'https://shop.com'}, pageClient.client);

    const requests = await developmentTools.getMetric(new nativeChromiumObservers.requestTiming(), 'onStop');
    const vitals = await developmentTools.getMetric(new nativeChromiumObservers.webVitals(), 'onStop');

    expect(requests.map(target => target.id)).toStrictEqual(['playwright']);
    expect(vitals.map(target => target.id)).toStrictEqual(['page-1']);
  });

  it.each([
    ['requestDurationP95', 'total', 'ms'],
    ['requestDuration:search', 'total', 'ms'],
    ['requestTtfbP95', 'total', 'ms'],
    ['apiRequestDurationP95', 'total', 'ms'],
    ['requestCount', 'cumulative', 'count'],
  ])('should classify %s as %s in %s', (metric, kind, unit) => {
    expect(classifyMetric(metric)).toBe(kind);
    expect(metricUnit(metric)).toBe(unit);
  });
});
