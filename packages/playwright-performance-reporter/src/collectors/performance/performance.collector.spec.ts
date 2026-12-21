import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  nativeChromiumObservers,
  type ChromiumMetricObserver,
  type Options,
  type ResultAccumulator,
} from '../..';
import {
  parseWorkerMeasurements,
} from '../../helpers/platform/worker-measurements';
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
 * Observer that records the given value as the snapshot `store` when its test or step stops
 *
 * @param state value to record
 */
function storeObserver(state: unknown): ChromiumMetricObserver {
  return {
    name: 'store',
    plugins: [],
    onStart: async () => undefined,
    onSampling: async () => undefined,
    async onStop(_accumulator, _client, snapshots) {
      snapshots.recordSnapshot('store', state);
    },
  };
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

    const urls = chunks.flatMap(chunk => Object.values(chunk['test-1']!).flatMap(performance => performance.stopMetrics.map(metric => metric.url)));
    expect(urls).toStrictEqual(['https://example.com', 'https://example.com']);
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

  it('should carry the snapshots of the observers into the chunks and through the attachment, as copies', async () => {
    const state = {todos: [{title: 'a', done: false}], filter: null};
    const context = new BrowserContextFixture([new PageFixture('https://example.com')]);
    const collector = new PerformanceCollector({
      ...options,
      browsers: {chromium: {onTest: {metrics: [storeObserver(state)]}}},
      snapshots: {enabled: true},
    }, new TestInfoFixture().testInfo);
    collector.observeContext(context.context);

    await collector.testBegin();
    const chunks = await collector.testEnd();
    const attached = parseWorkerMeasurements(new TextEncoder().encode(JSON.stringify(chunks)));

    const snapshots = chunks.flatMap(chunk => Object.values(chunk['test-1']!)).flatMap(performance => performance.stopMetrics.map(metric => metric.snapshots));
    expect({snapshots, attached}).toStrictEqual({snapshots: [{store: state}], attached: {chunks}});
    expect(snapshots[0]?.['store']).not.toBe(state);
  });
});
