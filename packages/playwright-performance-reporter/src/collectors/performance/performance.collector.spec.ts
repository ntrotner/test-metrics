import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  nativeChromiumObservers,
  type Options,
  type ResultAccumulator,
} from '../..';
import {
  PerformanceCollector,
} from './performance.collector';
import {
  BrowserContextFixture,
  PageFixture,
  TestInfoFixture,
} from './performance.collector.fixture';

const options: Options = {
  deleteOnFailure: false,
  budgets: {rules: [{metric: 'usedJsHeapSize', max: 1}]},
  browsers: {
    chromium: {
      onTest: {metrics: [new nativeChromiumObservers.usedJsHeapSize()]},
      onTestStep: {metrics: [new nativeChromiumObservers.usedJsHeapSize()]},
    },
  },
};

/**
 * Urls of the pages measured at the end of each test or step
 *
 * @param chunks chunks the collector wrote
 */
function stoppedUrls(chunks: ResultAccumulator[]): Array<string | undefined> {
  return chunks.flatMap(chunk => Object.values(chunk['test-1']!).flatMap(performance => performance.stopMetrics.map(metric => metric.url)));
}

describe('Performance collector', () => {
  it('should measure the test and its nested steps on the pages of the context', async () => {
    const page = new PageFixture('about:blank');
    const context = new BrowserContextFixture([page]);
    const collector = new PerformanceCollector(options, new TestInfoFixture().testInfo);

    collector.observeContext(context.context);
    await collector.testBegin();
    page.navigate('https://example.com');
    await collector.stepBegin('outer');
    await collector.stepBegin('inner');
    await collector.stepEnd();
    await collector.stepEnd();
    await collector.stepEnd();
    const chunks = await collector.testEnd();

    const entries = chunks.flatMap((chunk: ResultAccumulator) => Object.entries(chunk['test-1']!));
    expect(entries.map(([, performance]) => performance.name)).toStrictEqual([
      ' > chromium > example.spec.ts > suite > test',
      'outer',
      'outer > inner',
      'outer > inner',
      'outer',
      ' > chromium > example.spec.ts > suite > test',
    ]);
    expect(entries[0]?.[1].execution).toStrictEqual({repeatEachIndex: 2, retry: 1});
    const [, stop] = entries.at(-1)!;
    expect(stop.stopMetrics).toStrictEqual([{
      metric: {usedJsHeapSize: 42}, id: 'page-1', type: 'page', url: 'https://example.com',
    }]);
  });

  it('should measure pages opened later and skip pages without session', async () => {
    const context = new BrowserContextFixture([]);
    const collector = new PerformanceCollector(options, new TestInfoFixture().testInfo);
    collector.observeContext(context.context);

    context.newCDPSession.mockRejectedValueOnce(new Error('Target closed'));
    context.emit('page', new PageFixture('https://closed.com'));
    context.emit('page', new PageFixture('https://example.com'));
    await collector.stepBegin('step');
    await collector.stepEnd();
    const chunks = await collector.testEnd();

    expect(stoppedUrls(chunks)).toStrictEqual(['https://example.com', 'https://example.com']);
  });

  it('should skip pages whose session is no CDP session', async () => {
    const context = new BrowserContextFixture([new PageFixture('https://no-session.com'), new PageFixture('https://example.com')]);
    // @ts-expect-error -- a session without send, on and off, as Playwright never returns it
    context.newCDPSession.mockResolvedValueOnce({});
    const collector = new PerformanceCollector(options, new TestInfoFixture().testInfo);
    collector.observeContext(context.context);

    await collector.stepBegin('step');
    await collector.stepEnd();
    const chunks = await collector.testEnd();

    expect(stoppedUrls(chunks)).toStrictEqual(['https://example.com', 'https://example.com']);
  });

  it('should stop measuring a page once it is closed', async () => {
    const closing = new PageFixture('https://closing.com');
    const context = new BrowserContextFixture([closing, new PageFixture('https://example.com')]);
    const collector = new PerformanceCollector(options, new TestInfoFixture().testInfo);
    collector.observeContext(context.context);

    await collector.testBegin();
    closing.emit('close');
    await collector.stepBegin('step');
    await collector.stepEnd();
    const chunks = await collector.testEnd();

    expect(stoppedUrls(chunks)).toStrictEqual(['https://example.com', 'https://example.com']);
  });

  it('should apply the title pattern of the step selection to test.step()', async () => {
    const context = new BrowserContextFixture([new PageFixture('https://example.com')]);
    const collector = new PerformanceCollector({...options, steps: {categories: ['test.step', 'pw:api'], titlePattern: 'Open *'}}, new TestInfoFixture().testInfo);
    collector.observeContext(context.context);

    await collector.stepBegin('Open profile');
    await collector.stepBegin('Open nested');
    await collector.stepEnd();
    await collector.stepEnd();
    await collector.stepBegin('Close');
    await collector.stepEnd();
    const chunks = await collector.testEnd();

    const names = chunks.flatMap(chunk => Object.values(chunk['test-1']!).map(performance => performance.name));
    expect(names).toStrictEqual(['Open profile', 'Open profile > Open nested', 'Open profile > Open nested', 'Open profile', ' > chromium > example.spec.ts > suite > test']);
  });

  it('should measure firefox through page.evaluate without CDP sessions or throttling', async () => {
    const page = new PageFixture('https://example.com');
    page.evaluate.mockResolvedValue({timeToFirstByte: 5});
    const context = new BrowserContextFixture([page]);
    const firefoxOptions: Options = {
      ...options,
      browsers: {
        firefox: {
          conditions: {cpuSlowdown: 4},
          onTest: {metrics: [new nativeChromiumObservers.navigationTiming(), new nativeChromiumObservers.usedJsHeapSize()]},
        },
      },
    };
    const collector = new PerformanceCollector(firefoxOptions, new TestInfoFixture().testInfo, 'firefox');

    collector.observeContext(context.context);
    await collector.testBegin();
    const chunks = await collector.testEnd();

    expect(context.newCDPSession).not.toHaveBeenCalled();
    expect(page.evaluate).toHaveBeenCalled();
    const [stop] = Object.values(chunks.at(-1)!['test-1']!);
    expect(stop?.stopMetrics).toStrictEqual([
      {
        metric: {timeToFirstByte: 5}, id: 'page-1', type: 'page', url: 'https://example.com',
      },
      {
        metric: {unsupported: 'usedJsHeapSize'}, id: 'page-1', type: 'page', url: 'https://example.com',
      },
    ]);
  });
});
