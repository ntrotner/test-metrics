import {
  afterEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import {
  type MetricObserver,
  type ObserverCapability,
  Logger,
} from '@test-metrics/core';
import {
  type CDP,
} from '../../types/clients.interfaces';
import {
  playwrightTargetType,
} from '../chromium/chromium-session.consts';
import {
  NetworkActivityObserver,
} from '../chromium/observers/network-activity/network-activity.observer';
import {
  createEvaluateClient,
  EvaluateClient,
} from './evaluate.client';

describe('Evaluate client for browsers without CDP', () => {
  it.each([
    {value: {score: 1}, type: 'object'},
    {value: [1, 2], type: 'object'},
    {value: 42, type: 'number'},
    {value: 'text', type: 'string'},
    {value: true, type: 'boolean'},
    {value: undefined, type: 'undefined'},
    {value: null, type: 'object'},
  ])('should resolve Runtime.evaluate of $value as $type', async ({value, type}) => {
    const evaluate = vi.fn(async (_expression: string): Promise<unknown> => value);
    const client = createEvaluateClient(evaluate, 'firefox');

    await expect(client.Runtime.evaluate({expression: '1 + 1', returnByValue: true})).resolves.toStrictEqual({result: {type, value}});
    expect(evaluate).toHaveBeenCalledWith('1 + 1');
  });

  it('should answer Runtime.evaluate and reject other commands in the callback form', async () => {
    const client = createEvaluateClient(async () => 1, 'webkit');
    const callback = vi.fn();

    client.send('Runtime.evaluate', {expression: '1'}, callback);
    client.send('Performance.getMetrics', callback);
    await new Promise(setImmediate);

    expect(callback).toHaveBeenCalledWith(false, {result: {type: 'number', value: 1}});
    expect(callback).toHaveBeenCalledWith(true, new Error('Performance.getMetrics is not available in webkit'));
  });

  it('should reject every command other than Runtime.evaluate', async () => {
    const evaluate = vi.fn(async (): Promise<unknown> => 1);
    const client = createEvaluateClient(evaluate, 'firefox');

    await expect(client.Profiler.start()).rejects.toThrow('Profiler.start is not available in firefox');
    await expect(client.send('Performance.getMetrics')).rejects.toThrow('Performance.getMetrics is not available in firefox');
    expect(evaluate).not.toHaveBeenCalled();
  });

  it('should resolve the exception of a throwing evaluate', async () => {
    const client = createEvaluateClient(async () => {
      throw new Error('ReferenceError: x is not defined');
    }, 'webkit');

    await expect(client.Runtime.evaluate({expression: 'x'})).resolves.toStrictEqual({
      result: {type: 'object', subtype: 'error'},
      exceptionDetails: {text: 'Error: ReferenceError: x is not defined'},
    });
  });

  it('should evaluate an empty expression when the expression is not a string', async () => {
    const evaluate = vi.fn(async (): Promise<unknown> => undefined);
    const client = createEvaluateClient(evaluate, 'firefox');

    // @ts-expect-error -- an invalid expression, which the client replaces with an empty one
    await client.Runtime.evaluate({expression: 42});

    expect(evaluate).toHaveBeenCalledWith('');
  });

  it('should accept event subscriptions that never fire', () => {
    const client = createEvaluateClient(async () => 1, 'webkit');
    const listener = vi.fn();

    client.on('disconnect', listener);
    const unsubscribe = client.Network.requestWillBeSent(listener);

    expect(unsubscribe).toBeTypeOf('function');
    expect(() => {
      unsubscribe();
    }).not.toThrow();
    expect(listener).not.toHaveBeenCalled();
  });
});

/**
 * Observer that marks the hook it ran in
 *
 * @param name name of the observer
 * @param capabilities what the observer needs, none for the default
 */
function probeObserver(name: string, capabilities?: MetricObserver<CDP.Client>['capabilities']): MetricObserver<CDP.Client> {
  return {
    name,
    ...(capabilities === undefined ? {} : {capabilities}),
    plugins: [],
    async onStart(accumulator) {
      accumulator['onStart'] = 1;
    },
    async onSampling(accumulator) {
      accumulator['onSampling'] = 1;
    },
    async onStop(accumulator, client) {
      const response = await client.Runtime.evaluate({expression: 'document.title', returnByValue: true});
      accumulator['title'] = String(response.result.value);
    },
  };
}

/**
 * Evaluate client that also offers the network events of WebDriver BiDi, like a connected Firefox
 */
class BidiNetworkClient extends EvaluateClient {
  protected override availableCapabilities(): readonly ObserverCapability[] {
    return [...super.availableCapabilities(), 'bidi-network'];
  }
}

describe('Evaluate development tools for browsers without CDP', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should run evaluate observers on the pages', async () => {
    const developmentTools = new EvaluateClient('firefox');
    const evaluate = vi.fn(async (): Promise<unknown> => 'Example');
    developmentTools.addTarget({id: 'page-1', type: 'page', url: 'https://example.com'}, createEvaluateClient(evaluate, 'firefox'));

    const metrics = await developmentTools.getMetric(probeObserver('evaluateProbe', ['evaluate']), 'onStop');

    expect(metrics).toStrictEqual([{
      metric: {title: 'Example'}, id: 'page-1', type: 'page', url: 'https://example.com',
    }]);
    expect(evaluate).toHaveBeenCalledWith('document.title');
    expect(developmentTools.getBrowserName()).toBe('firefox');
  });

  it('should skip observers that need CDP with one warning and mark them unsupported on stop', async () => {
    const warning = vi.spyOn(Logger, 'warning').mockImplementation(() => {});
    const evaluate = vi.fn(async (): Promise<unknown> => 'Example');
    const developmentTools = new EvaluateClient('webkit');
    developmentTools.addTarget({id: 'page-1', type: 'page', url: 'https://example.com'}, createEvaluateClient(evaluate, 'webkit'));
    developmentTools.addTarget({id: 'page-2', type: 'page', url: 'https://example.org'}, createEvaluateClient(evaluate, 'webkit'));
    const cdpObserver = probeObserver('cdpProbe');

    await expect(developmentTools.getMetric(cdpObserver, 'onStart')).resolves.toStrictEqual([]);
    await expect(developmentTools.getMetric(cdpObserver, 'onSampling')).resolves.toStrictEqual([]);
    await expect(developmentTools.getMetric(cdpObserver, 'onStop')).resolves.toStrictEqual([
      {
        metric: {unsupported: 'cdpProbe'}, id: 'page-1', type: 'page', url: 'https://example.com',
      },
      {
        metric: {unsupported: 'cdpProbe'}, id: 'page-2', type: 'page', url: 'https://example.org',
      },
    ]);
    await expect(developmentTools.getMetric(probeObserver('explicitCdpProbe', ['cdp']), 'onStop')).resolves.toStrictEqual([
      {
        metric: {unsupported: 'explicitCdpProbe'}, id: 'page-1', type: 'page', url: 'https://example.com',
      },
      {
        metric: {unsupported: 'explicitCdpProbe'}, id: 'page-2', type: 'page', url: 'https://example.org',
      },
    ]);

    expect({evaluateCalls: evaluate.mock.calls, warnings: warning.mock.calls}).toStrictEqual({
      evaluateCalls: [],
      warnings: [
        ['Observer "cdpProbe" needs the Chrome DevTools Protocol and is not supported in webkit'],
        ['Observer "explicitCdpProbe" needs the Chrome DevTools Protocol and is not supported in webkit'],
      ],
    });
  });

  it('should run observers of the recordings of Playwright on the recording target', async () => {
    const warning = vi.spyOn(Logger, 'warning').mockImplementation(() => {});
    const developmentTools = new EvaluateClient('firefox');
    developmentTools.addTarget({id: 'page-1', type: 'page', url: 'https://example.com'}, createEvaluateClient(async () => 'Example', 'firefox'));
    developmentTools.addTarget({id: 'playwright', type: playwrightTargetType, url: ''}, createEvaluateClient(async () => 'Recording', 'firefox'));
    const observer = probeObserver('playwrightProbe', ['playwright']);

    await expect(developmentTools.getMetric(observer, 'onStart')).resolves.toStrictEqual([{
      metric: {onStart: 1}, id: 'playwright', type: playwrightTargetType, url: '',
    }]);
    expect(warning).not.toHaveBeenCalled();
  });

  it('should keep networkActivity unsupported with one warning on the evaluate path', async () => {
    const warning = vi.spyOn(Logger, 'warning').mockImplementation(() => {});
    const developmentTools = new EvaluateClient('firefox');
    developmentTools.addTarget({id: 'page-1', type: 'page', url: 'https://example.com'}, createEvaluateClient(async () => 'Example', 'firefox'));
    const observer = new NetworkActivityObserver();

    await developmentTools.getMetric(observer, 'onStart');
    await developmentTools.getMetric(observer, 'onSampling');

    await expect(developmentTools.getMetric(observer, 'onStop')).resolves.toStrictEqual([{
      metric: {unsupported: 'networkActivity'}, id: 'page-1', type: 'page', url: 'https://example.com',
    }]);
    expect(warning.mock.calls).toStrictEqual([
      ['Observer "networkActivity" needs the Chrome DevTools Protocol and is not supported in firefox'],
    ]);
  });

  it('should run observers of a capability that a subclass adds to the available ones', async () => {
    const warning = vi.spyOn(Logger, 'warning').mockImplementation(() => {});
    const developmentTools = new BidiNetworkClient('firefox');
    developmentTools.addTarget({id: 'page-1', type: 'page', url: 'https://example.com'}, createEvaluateClient(async () => 'Example', 'firefox'));

    await expect(developmentTools.getMetric(probeObserver('bidiProbe', ['cdp', 'bidi-network']), 'onStop')).resolves.toStrictEqual([{
      metric: {title: 'Example'}, id: 'page-1', type: 'page', url: 'https://example.com',
    }]);
    await expect(developmentTools.getMetric(probeObserver('cdpProbe'), 'onStop')).resolves.toStrictEqual([{
      metric: {unsupported: 'cdpProbe'}, id: 'page-1', type: 'page', url: 'https://example.com',
    }]);
    expect(warning.mock.calls).toStrictEqual([
      ['Observer "cdpProbe" needs the Chrome DevTools Protocol and is not supported in firefox'],
    ]);
  });
});
