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
  WebkitDevelopmentTools,
} from './client';

describe('Webkit development tools', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should connect without targets and measure nothing', async () => {
    vi.spyOn(Logger, 'warning').mockImplementation(() => {});
    const developmentTools = new WebkitDevelopmentTools();

    await developmentTools.connect();

    expect(developmentTools.getBrowserName()).toBe('webkit');
    await expect(developmentTools.getMetric(new nativeChromiumObservers.usedJsHeapSize(), 'onStop')).resolves.toEqual([]);
  });

  it('should mark observers that need CDP as unsupported in webkit', async () => {
    const warning = vi.spyOn(Logger, 'warning').mockImplementation(() => {});
    const developmentTools = new WebkitDevelopmentTools();
    developmentTools.addTarget({id: 'page-1', type: 'page', url: 'https://example.com'}, createEvaluateClient(async () => 1, 'webkit'));

    await expect(developmentTools.getMetric(new nativeChromiumObservers.usedJsHeapSize(), 'onStop')).resolves.toEqual([{
      metric: {unsupported: 'usedJsHeapSize'}, id: 'page-1', type: 'page', url: 'https://example.com',
    }]);
    expect(warning).toHaveBeenCalledWith('Observer "usedJsHeapSize" needs the Chrome DevTools Protocol and is not supported in webkit');
  });
});
