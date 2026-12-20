import {
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';
import {
  BrowserClientFixture,
} from '../browsers/client.fixture';
import {
  nativeChromiumObservers,
} from '../browsers/chromium/observers';
import {
  EvaluateDevelopmentTools,
} from '../browsers/evaluate';
import {
  MetricsEngine,
} from './metrics-engine';

describe('Metrics engine', () => {
  let metricsEngine: MetricsEngine;
  let mockBrowserClient: BrowserClientFixture;

  beforeEach(() => {
    metricsEngine = new MetricsEngine();
    mockBrowserClient = new BrowserClientFixture();
  });

  it('should select the correct browser from input', () => {
    void metricsEngine.setupBrowser('chromium', {});
    expect(metricsEngine.getBrowser()).toEqual('chromium');

    void metricsEngine.setupBrowser('firefox', {});
    expect(metricsEngine.getBrowser()).toEqual('firefox');

    void metricsEngine.setupBrowser('webkit', {});
    expect(metricsEngine.getBrowser()).toEqual('webkit');

    void metricsEngine.setupBrowser('chrome', {});
    expect(metricsEngine.getBrowser()).toEqual(undefined);
  });

  it.each(['firefox', 'webkit'])('should set up %s with tools that only evaluate', async browser => {
    await expect(metricsEngine.setupBrowser(browser, {})).resolves.toBe(true);

    expect(metricsEngine['browser']).toBeInstanceOf(EvaluateDevelopmentTools);
    expect(metricsEngine.getBrowser()).toEqual(browser);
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
    expect(response).toEqual(undefined);
  });

  it('should collect all metric by browser', async () => {
    metricsEngine['browser'] = mockBrowserClient.client;
    mockBrowserClient.getMetric.mockResolvedValue(Promise.resolve([{metric1: 123}, {metric2: 456}]));
    const metricObserver = new nativeChromiumObservers.usedJsHeapSize();
    const metric = await metricsEngine.getMetric(metricObserver, 'onStop');

    expect(metric).toEqual([{metric1: 123}, {metric2: 456}]);
  });
});
