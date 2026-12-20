import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  BrowserContextFixture,
} from '../performance/performance.collector.fixture';
import {
  ApiRequestContextFixture,
} from './request.collector.fixture';
import {
  RequestCollector,
} from './request.collector';

const pageRequest = (url: string, timing: Record<string, number>, status?: number) => ({
  url: () => url,
  method: () => 'GET',
  resourceType: () => 'fetch',
  timing: () => ({
    startTime: Date.now() - 30, requestStart: -1, responseStart: -1, responseEnd: -1, ...timing,
  }),
  response: async () => (status === undefined ? null : {status: () => status}),
});

/**
 * Response of the API request context, with the timing of newer Playwright versions if given
 *
 * @param status HTTP status of the response
 * @param timing what `timing()` of the response returns
 */
const apiResponse = (status: number, timing?: Record<string, number>) => ({
  status: () => status, url: () => 'https://api.shop.com/users', ...(timing ? {timing: () => timing} : {}),
});

describe('Request recorder', () => {
  it('should record the finished and failed requests of the pages', async () => {
    const recorder = new RequestCollector();
    const context = new BrowserContextFixture();
    recorder.observeContext(context.context);

    context.emit('requestfinished', pageRequest('https://shop.com/api', {requestStart: 10, responseStart: 60, responseEnd: 80}, 200));
    context.emit('requestfailed', pageRequest('https://shop.com/blocked', {}));
    await new Promise(setImmediate);

    // Requests are recorded once their response is known, so in order of completion
    const finished = recorder.requests.find(request => request.url === 'https://shop.com/api');
    const failed = recorder.requests.find(request => request.url === 'https://shop.com/blocked');
    expect(finished).toMatchObject({
      url: 'https://shop.com/api', method: 'GET', status: 200, resourceType: 'fetch', duration: 80, timeToFirstByte: 50, failed: false, api: false,
    });
    expect(finished?.startTime).toBeTypeOf('number');
    expect(failed).toStrictEqual(expect.objectContaining({status: 0, failed: true, timeToFirstByte: undefined}));
    // Without a response end, the duration lasts until the failure
    expect(failed?.duration).toBeGreaterThanOrEqual(30);
    expect(failed?.duration).toBeLessThan(5000);
  });

  it('should record the requests of the API request context and keep its other members', async () => {
    const recorder = new RequestCollector();
    const request = new ApiRequestContextFixture();
    request.get.mockImplementation(async () => apiResponse(200, {
      startTime: 0, requestStart: 5, responseStart: 25, responseEnd: 40,
    }));
    request.fetch.mockImplementation(async () => apiResponse(404));
    request.post.mockRejectedValue(new Error('ECONNREFUSED'));
    request.storageState.mockResolvedValue({cookies: []});
    const wrapped = recorder.wrapApiRequest(request.request);

    const found = await wrapped.get('/users');
    const missing = await wrapped.fetch('/missing', {method: 'delete'});
    await expect(wrapped.post('/users')).rejects.toThrow('ECONNREFUSED');
    const storageState = await wrapped.storageState();
    expect({found: found.status(), missing: missing.status(), storageState}).toStrictEqual({found: 200, missing: 404, storageState: {cookies: []}});

    expect(request.get).toHaveBeenCalledWith('/users', undefined);
    expect(recorder.requests.map(({method, status, timeToFirstByte, failed, api}) => ({
      method, status, timeToFirstByte, failed, api,
    }))).toStrictEqual([
      {
        method: 'GET', status: 200, timeToFirstByte: 20, failed: false, api: true,
      },
      {
        method: 'DELETE', status: 404, timeToFirstByte: undefined, failed: false, api: true,
      },
      {
        method: 'POST', status: 0, timeToFirstByte: undefined, failed: true, api: true,
      },
    ]);
    // Only the request with a timing has a duration known in advance
    expect([recorder.requests[0]?.duration, recorder.requests[1]?.url, recorder.requests[2]?.url]).toStrictEqual([40, 'https://api.shop.com/users', '/users']);
  });
});
