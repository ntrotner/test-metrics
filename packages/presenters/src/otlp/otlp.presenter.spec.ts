/* eslint-disable @typescript-eslint/naming-convention -- the test data uses metric names of the observers */
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import {
  Logger,
  type ResultAccumulator,
  testCaseParent,
} from '@test-metrics/core';
import {
  nativePresenters,
} from '..';

const chunk: ResultAccumulator = {
  'case-1': {
    [testCaseParent]: {
      name: 'loads the page',
      startMetrics: [],
      stopMetrics: [{type: 'page', metric: {JSHeapUsedSize: 2048}}],
      samplingMetrics: [],
      startMeasurement: 1_734_700_000_000,
      endMeasurement: 1_734_700_000_123,
    },
  },
};

/**
 * Parse the file the presenter wrote
 *
 * @param file output file of the presenter
 */
const readJson = (file: string): unknown => JSON.parse(fs.readFileSync(file, 'utf8'));

describe('Otlp presenter', () => {
  let outputDir: string;
  let file: string;

  beforeEach(() => {
    outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'otlp-presenter-'));
    file = path.join(outputDir, 'otlp.json');
    vi.spyOn(Logger, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    fs.rmSync(outputDir, {recursive: true, force: true});
  });

  it('should write the export request of the final metrics to the file', async () => {
    const presenter = new nativePresenters.otlpPresenter({file});

    expect(await presenter.write(chunk)).toBe(true);
    expect(await presenter.close()).toBe(true);
    expect(readJson(file)).toMatchObject({
      resourceMetrics: [{scopeMetrics: [{metrics: [{name: 'JSHeapUsedSize', unit: 'By'}]}]}],
    });
  });

  it('should write the file with empty metrics without data points', async () => {
    const presenter = new nativePresenters.otlpPresenter({file});

    expect(await presenter.close()).toBe(true);
    expect(readJson(file)).toMatchObject({resourceMetrics: [{scopeMetrics: [{metrics: []}]}]});
  });

  it('should export only once when closed twice', async () => {
    const presenter = new nativePresenters.otlpPresenter({file});
    await presenter.write(chunk);
    expect(await presenter.close()).toBe(true);
    fs.rmSync(file);

    expect(await presenter.close()).toBe(true);
    expect(fs.existsSync(file)).toBe(false);
  });

  it('should reject writes after close', async () => {
    const presenter = new nativePresenters.otlpPresenter({file});
    await presenter.close();

    expect(await presenter.write(chunk)).toBe(false);
  });

  it('should resolve false and log when a chunk cannot be collected', async () => {
    const presenter = new nativePresenters.otlpPresenter({file});

    // @ts-expect-error -- a chunk that is not an object makes collecting throw
    expect(await presenter.write(null)).toBe(false);
    expect(Logger.error).toHaveBeenCalledWith('OTLP presenter could not collect a chunk: TypeError');
  });

  it('should log once and export nothing without endpoint and file', async () => {
    const presenter = new nativePresenters.otlpPresenter({});

    expect(Logger.error).toHaveBeenCalledOnce();
    expect(await presenter.write(chunk)).toBe(true);
    expect(await presenter.close()).toBe(false);
    expect(fs.readdirSync(outputDir)).toStrictEqual([]);
  });

  it('should resolve false and log when the file cannot be written', async () => {
    const presenter = new nativePresenters.otlpPresenter({file: path.join(outputDir, 'missing', 'otlp.json')});
    await presenter.write(chunk);

    await expect(presenter.close()).resolves.toBe(false);
    expect(Logger.error).toHaveBeenCalled();
  });

  it('should resolve false and log when the export cannot be built', async () => {
    // @ts-expect-error -- metrics that are not a list, as an untyped config may pass them
    const presenter = new nativePresenters.otlpPresenter({file, metrics: 5});
    await presenter.write(chunk);

    expect(await presenter.close()).toBe(false);
    expect(Logger.error).toHaveBeenCalledWith('OTLP presenter could not build the export: TypeError');
    expect(fs.existsSync(file)).toBe(false);
  });

  it('should export nothing when deleted before close', async () => {
    const presenter = new nativePresenters.otlpPresenter({file});
    await presenter.write(chunk);

    expect(await presenter.delete()).toBe(true);
    expect(await presenter.close()).toBe(true);
    expect(fs.existsSync(file)).toBe(false);
  });

  it('should remove the written file when deleted after close', async () => {
    const presenter = new nativePresenters.otlpPresenter({file});
    await presenter.write(chunk);
    await presenter.close();

    expect(await presenter.delete()).toBe(true);
    expect(fs.existsSync(file)).toBe(false);
  });

  it('should resolve false and log when the written file cannot be removed', async () => {
    const presenter = new nativePresenters.otlpPresenter({file});
    await presenter.write(chunk);
    await presenter.close();
    fs.rmSync(file);
    fs.mkdirSync(path.join(file, 'content'), {recursive: true});

    expect(await presenter.delete()).toBe(false);
    expect(Logger.error).toHaveBeenCalledOnce();
  });

  describe('endpoint', () => {
    /**
     * Stub fetch with a response
     *
     * @param response response of every request
     */
    const stubFetch = (response: Response | Promise<Response> = new Response(null, {status: 200})) => {
      const fetchMock = vi.fn(async (_url: URL, _init: RequestInit) => response);
      vi.stubGlobal('fetch', fetchMock);
      return fetchMock;
    };

    it.each([
      ['http://localhost:4318', 'http://localhost:4318/v1/metrics'],
      ['http://localhost:4318/', 'http://localhost:4318/v1/metrics'],
      ['http://localhost:4318/otlp/v1/metrics', 'http://localhost:4318/otlp/v1/metrics'],
      ['http://localhost:4318/otlp/', 'http://localhost:4318/otlp/v1/metrics'],
    ])('should send %s to %s', async (endpoint, url) => {
      const fetchMock = stubFetch();
      const presenter = new nativePresenters.otlpPresenter({endpoint});
      await presenter.write(chunk);

      expect(await presenter.close()).toBe(true);
      expect(fetchMock).toHaveBeenCalledOnce();
      expect(String(fetchMock.mock.calls[0]?.[0])).toBe(url);
    });

    it('should POST the file content as JSON with the user headers and a timeout', async () => {
      const fetchMock = stubFetch();
      const presenter = new nativePresenters.otlpPresenter({
        endpoint: 'http://localhost:4318',
        file,
        headers: {'x-api-key': 'key', 'Content-Type': 'text/plain'},
      });
      await presenter.write(chunk);
      await presenter.close();

      const init = fetchMock.mock.calls[0]?.[1];
      expect(init?.method).toBe('POST');
      expect(init?.redirect).toBe('error');
      expect(init?.headers).toStrictEqual({'x-api-key': 'key', 'Content-Type': 'application/json'});
      expect(init?.signal).toBeInstanceOf(AbortSignal);
      expect(init?.body).toBe(fs.readFileSync(file, 'utf8'));
    });

    it('should log the cause code when the request fails', async () => {
      stubFetch(Promise.reject(new TypeError('fetch failed', {cause: Object.assign(new Error('connect'), {code: 'ECONNREFUSED'})})));
      const presenter = new nativePresenters.otlpPresenter({endpoint: 'http://localhost:4318'});
      await presenter.write(chunk);

      await expect(presenter.close()).resolves.toBe(false);
      expect(Logger.error).toHaveBeenCalledWith('OTLP presenter could not send to http://localhost:4318/v1/metrics: TypeError ECONNREFUSED');
    });

    it.each([
      ['status 500', () => new Response('error', {status: 500})],
      ['status 400 with a non-JSON body', () => new Response('<html>bad request</html>', {status: 400})],
      ['a timeout', async () => {
        throw new DOMException('', 'TimeoutError');
      }],
    ])('should resolve false after one attempt on %s', async (_name, respond) => {
      const fetchMock = vi.fn(async (_url: URL, _init: RequestInit) => respond());
      vi.stubGlobal('fetch', fetchMock);
      const presenter = new nativePresenters.otlpPresenter({endpoint: 'http://localhost:4318'});
      await presenter.write(chunk);

      await expect(presenter.close()).resolves.toBe(false);
      expect(fetchMock).toHaveBeenCalledOnce();
      expect(Logger.error).toHaveBeenCalledOnce();
    });

    it('should resolve false and log when the request fails with a value that is not an error', async () => {
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- fetch may reject with any value
      stubFetch(Promise.reject('boom'));
      const presenter = new nativePresenters.otlpPresenter({endpoint: 'http://localhost:4318'});
      await presenter.write(chunk);

      await expect(presenter.close()).resolves.toBe(false);
      expect(Logger.error).toHaveBeenCalledWith('OTLP presenter could not send to http://localhost:4318/v1/metrics: unknown error');
    });

    it('should resolve false without a request for an invalid endpoint', async () => {
      const fetchMock = stubFetch();
      const presenter = new nativePresenters.otlpPresenter({endpoint: 'not a url'});
      await presenter.write(chunk);

      await expect(presenter.close()).resolves.toBe(false);
      expect(fetchMock).not.toHaveBeenCalled();
      expect(Logger.error).toHaveBeenCalledOnce();
    });

    it.each([
      ['a response', () => new Response(null, {status: 401})],
      ['an error', async () => {
        throw new Error('Bearer secret-token user:pass token=x');
      }],
    ])('should never log the headers, credentials or query on %s', async (_name, respond) => {
      vi.stubGlobal('fetch', vi.fn(async () => respond()));
      const presenter = new nativePresenters.otlpPresenter({
        endpoint: 'http://user:pass@localhost:4318?token=x',
        headers: {Authorization: 'Bearer secret-token'},
      });
      await presenter.write(chunk);
      await presenter.close();

      const logged = JSON.stringify(vi.mocked(Logger.error).mock.calls);
      expect(logged).toContain('http://localhost:4318/v1/metrics');
      for (const secret of ['secret-token', 'user', 'pass', 'token=x', 'Authorization']) {
        expect(logged).not.toContain(secret);
      }
    });

    it('should send the request when the file cannot be written', async () => {
      const fetchMock = stubFetch();
      const presenter = new nativePresenters.otlpPresenter({endpoint: 'http://localhost:4318', file: path.join(outputDir, 'missing', 'otlp.json')});
      await presenter.write(chunk);

      expect(await presenter.close()).toBe(false);
      expect(fetchMock).toHaveBeenCalledOnce();
    });

    it('should write the file when the request fails', async () => {
      stubFetch(new Response(null, {status: 503}));
      const presenter = new nativePresenters.otlpPresenter({endpoint: 'http://localhost:4318', file});
      await presenter.write(chunk);

      expect(await presenter.close()).toBe(false);
      expect(readJson(file)).toMatchObject({resourceMetrics: [{scopeMetrics: [{metrics: [{name: 'JSHeapUsedSize'}]}]}]});
    });

    it('should not send without data points but still write the file', async () => {
      const fetchMock = stubFetch();
      const presenter = new nativePresenters.otlpPresenter({endpoint: 'http://localhost:4318', file});

      expect(await presenter.close()).toBe(true);
      expect(fetchMock).not.toHaveBeenCalled();
      expect(readJson(file)).toMatchObject({resourceMetrics: [{scopeMetrics: [{metrics: []}]}]});
    });

    it('should send nothing more when closed twice', async () => {
      const fetchMock = stubFetch();
      const presenter = new nativePresenters.otlpPresenter({endpoint: 'http://localhost:4318'});
      await presenter.write(chunk);
      await presenter.close();
      await presenter.close();

      expect(fetchMock).toHaveBeenCalledOnce();
    });
  });

  describe('collector', () => {
    let server: http.Server;
    let received: Array<{method: string | undefined; url: string | undefined; contentType: string | undefined; body: string}>;

    /**
     * Start a collector on a free port
     *
     * @param status status of the answer, none to never answer
     */
    const listen = async (status?: number): Promise<string> => {
      server = http.createServer((request, response) => {
        let body = '';
        request.setEncoding('utf8');
        request.on('data', (data: string) => {
          body += data;
        });
        request.on('end', () => {
          received.push({
            method: request.method, url: request.url, contentType: request.headers['content-type'], body,
          });
          if (status !== undefined) {
            response.writeHead(status, {'content-type': 'application/json', location: '/elsewhere'}).end('{}');
          }
        });
      });
      await new Promise<void>(resolve => {
        server.listen(0, '127.0.0.1', resolve);
      });
      const address = server.address();
      if (address === null || typeof address === 'string') {
        throw new Error('collector has no port');
      }

      return `http://127.0.0.1:${address.port}`;
    };

    beforeEach(() => {
      received = [];
    });

    afterEach(async () => {
      server.closeAllConnections();
      await new Promise(resolve => {
        server.close(resolve);
      });
    });

    it('should send the request to a collector', async () => {
      const endpoint = await listen(200);
      const presenter = new nativePresenters.otlpPresenter({endpoint, file});
      await presenter.write(chunk);

      expect(await presenter.close()).toBe(true);
      expect(received).toStrictEqual([{
        method: 'POST', url: '/v1/metrics', contentType: 'application/json', body: fs.readFileSync(file, 'utf8'),
      }]);
    });

    it('should resolve false after one request when the collector redirects', async () => {
      const endpoint = await listen(302);
      const presenter = new nativePresenters.otlpPresenter({endpoint});
      await presenter.write(chunk);

      expect(await presenter.close()).toBe(false);
      expect(received).toHaveLength(1);
      expect(Logger.error).toHaveBeenCalledOnce();
    });

    it('should resolve false when the collector does not answer in time', async () => {
      const endpoint = await listen();
      const presenter = new nativePresenters.otlpPresenter({endpoint, timeoutMs: 50});
      await presenter.write(chunk);

      expect(await presenter.close()).toBe(false);
      expect(Logger.error).toHaveBeenCalledWith(`OTLP presenter could not send to ${endpoint}/v1/metrics: TimeoutError`);
    });
  });
});
