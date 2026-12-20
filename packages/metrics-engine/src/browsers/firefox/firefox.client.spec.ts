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
  nativeChromiumObservers,
} from '../chromium/observers';
import {
  createEvaluateClient,
} from '../evaluate';
import {
  FirefoxClient,
} from './firefox.client';

describe('Firefox client', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should connect without targets and measure nothing', async () => {
    vi.spyOn(Logger, 'warning').mockImplementation(() => {});
    const developmentTools = new FirefoxClient();

    await developmentTools.connect();

    expect(developmentTools.getBrowserName()).toBe('firefox');
    await expect(developmentTools.getMetric(new nativeChromiumObservers.usedJsHeapSize(), 'onStop')).resolves.toStrictEqual([]);
  });

  it('should mark observers that need CDP as unsupported in firefox', async () => {
    const warning = vi.spyOn(Logger, 'warning').mockImplementation(() => {});
    const developmentTools = new FirefoxClient();
    developmentTools.addTarget({id: 'page-1', type: 'page', url: 'https://example.com'}, createEvaluateClient(async () => 1, 'firefox'));

    await expect(developmentTools.getMetric(new nativeChromiumObservers.usedJsHeapSize(), 'onStop')).resolves.toStrictEqual([{
      metric: {unsupported: 'usedJsHeapSize'}, id: 'page-1', type: 'page', url: 'https://example.com',
    }]);
    expect(warning).toHaveBeenCalledWith('Observer "usedJsHeapSize" needs the Chrome DevTools Protocol and is not supported in firefox');
  });
});
