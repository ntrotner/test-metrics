/* eslint-disable @typescript-eslint/naming-convention -- the answers are keyed by the BiDi command names */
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
} from '@test-metrics/core';
import {
  BrowserClientFixture,
} from '../browsers/browser.interfaces.fixture';
import {
  nativeChromiumObservers,
} from '../browsers/chromium/observers';
import {
  EvaluateClient,
} from '../browsers/evaluate';
import {
  WebSocketFixture,
} from '../helpers/platform/bidi-connection/bidi-connection.fixture';
import {
  BidiConnection,
} from '../helpers/platform/bidi-connection';
import {
  MetricsEngine,
} from './metrics.engine';

const bidiEndpoint = 'ws://127.0.0.1:9222/session';

describe('Metrics engine', () => {
  let metricsEngine: MetricsEngine;
  let mockBrowserClient: BrowserClientFixture;

  beforeEach(() => {
    metricsEngine = new MetricsEngine();
    mockBrowserClient = new BrowserClientFixture();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should select the correct browser from input', () => {
    void metricsEngine.setupBrowser('chromium', {});
    expect(metricsEngine.getBrowser()).toStrictEqual('chromium');

    void metricsEngine.setupBrowser('firefox', {});
    expect(metricsEngine.getBrowser()).toStrictEqual('firefox');

    void metricsEngine.setupBrowser('webkit', {});
    expect(metricsEngine.getBrowser()).toStrictEqual('webkit');

    void metricsEngine.setupBrowser('chrome', {});
    expect(metricsEngine.getBrowser()).toStrictEqual(undefined);
  });

  it.each(['firefox', 'webkit'])('should set up %s with tools that only evaluate', async browser => {
    await expect(metricsEngine.setupBrowser(browser, {})).resolves.toBe(true);

    expect(metricsEngine['browser']).toBeInstanceOf(EvaluateClient);
    expect(metricsEngine.getBrowser()).toStrictEqual(browser);
  });

  it('should not invoke the destroy hook if no browser is setted up', () => {
    metricsEngine.destroy();
    expect(mockBrowserClient.destroy).not.toHaveBeenCalled();
  });

  it('should invoke the destroy hook in the browser client', () => {
    metricsEngine['browser'] = mockBrowserClient.client;
    metricsEngine.destroy();
    expect(mockBrowserClient.destroy).toHaveBeenCalled();
  });

  it('should propagate metric to collect', async () => {
    metricsEngine['browser'] = mockBrowserClient.client;
    const metricObserver = new nativeChromiumObservers.usedJsHeapSize();
    await metricsEngine.getMetric(metricObserver, 'onStart');
    expect(mockBrowserClient.getMetric).toHaveBeenCalledWith(metricObserver, 'onStart');
  });

  it('should return undefined when getMetric failed in browser', async () => {
    metricsEngine['browser'] = mockBrowserClient.client;
    mockBrowserClient.getMetric.mockImplementation(() => {
      throw new Error('error');
    });

    const metricObserver = new nativeChromiumObservers.usedJsHeapSize();
    const response = await metricsEngine.getMetric(metricObserver, 'onStart');
    expect(response).toStrictEqual(undefined);
  });

  it('should collect all metric by browser', async () => {
    metricsEngine['browser'] = mockBrowserClient.client;
    mockBrowserClient.getMetric.mockResolvedValue(Promise.resolve([{metric1: 123}, {metric2: 456}]));
    const metricObserver = new nativeChromiumObservers.usedJsHeapSize();
    const metric = await metricsEngine.getMetric(metricObserver, 'onStop');

    expect(metric).toStrictEqual([{metric1: 123}, {metric2: 456}]);
  });

  it('should set up firefox with one warning when its BiDi endpoint refuses the connection', async () => {
    const warning = vi.spyOn(Logger, 'warning').mockImplementation(() => {});
    const connect = vi.fn(async () => {
      throw new Error('The BiDi endpoint refused the connection');
    });
    const engine = new MetricsEngine({endpoint: bidiEndpoint, connect});

    expect({
      setUp: await engine.setupBrowser('firefox', {}),
      metric: await engine.getMetric(new nativeChromiumObservers.navigationTiming(), 'onStop'),
      endpoints: connect.mock.calls,
      warnings: warning.mock.calls,
    }).toStrictEqual({
      setUp: true,
      metric: [],
      endpoints: [[bidiEndpoint], [bidiEndpoint]],
      warnings: [['Firefox is measured via page.evaluate, as WebDriver BiDi is not available', 'Error: The BiDi endpoint refused the connection']],
    });
  });

  it('should measure the tabs of firefox over its BiDi endpoint', async () => {
    vi.spyOn(Logger, 'warning').mockImplementation(() => {});
    const socket = new WebSocketFixture();
    socket.answer({
      'session.new': {sessionId: 'session-1', capabilities: {}},
      'session.subscribe': {subscription: 'subscription-1'},
      'browsingContext.getTree': {contexts: [{context: 'context-1', url: 'https://example.com/', parent: null}]},
    });
    const engine = new MetricsEngine({endpoint: bidiEndpoint, connect: async () => new BidiConnection(socket.socket)});

    await engine.setupBrowser('firefox', {});
    const metrics = await engine.getMetric(new nativeChromiumObservers.networkActivity(), 'onStart');

    expect(metrics?.map(({id, url}) => ({id, url}))).toStrictEqual([{id: 'context-1', url: 'https://example.com/'}]);
  });
});
