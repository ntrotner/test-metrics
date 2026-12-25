import {
  afterEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import {
  uncheckedBudgetRules,
} from '@test-metrics/core';
import {
  nativeChromiumObservers,
  type ChromiumMetricObserver,
  type Options,
  type ResultAccumulator,
} from '../..';
import {
  budgetExecutionsOf,
} from '../../helpers/performance/budget-samples';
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
  afterEach(() => {
    vi.useRealTimers();
  });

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

  it.each([1000, 200])('should give budgets 2 executions of steps of one name started %i ms apart', async gap => {
    vi.useFakeTimers({toFake: ['Date'], now: new Date('2026-01-01T00:00:00.100Z')});
    const onStop = vi.fn<ChromiumMetricObserver['onStop']>().mockImplementationOnce(async accumulator => {
      accumulator['value'] = 1;
    }).mockResolvedValue(undefined);
    const seeded: ChromiumMetricObserver = {
      name: 'seeded', plugins: [], onStart: async () => undefined, onSampling: async () => undefined, onStop,
    };
    const collector = new PerformanceCollector({
      deleteOnFailure: false, browsers: {chromium: {onTestStep: {metrics: [seeded]}}},
    }, new TestInfoFixture().testInfo);
    collector.observeContext(new BrowserContextFixture([new PageFixture('https://example.com')]).context);

    await collector.stepBegin('Render');
    await collector.stepEnd();
    vi.setSystemTime(Date.now() + gap);
    await collector.stepBegin('Render');
    await collector.stepEnd();
    const executions = budgetExecutionsOf(await collector.testEnd(), ['value'], new Map([['test-1', 'test']]));

    expect(uncheckedBudgetRules(executions, [{metric: 'value', max: 100}])).toMatchObject([
      {
        kind: 'partly-unchecked', executions: 2, uncheckedExecutions: 1, identities: [{testName: 'test', name: 'Render'}],
      },
    ]);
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

  it('should measure a mark as a zero-length step under its name', async () => {
    const context = new BrowserContextFixture([new PageFixture('https://example.com')]);
    const collector = new PerformanceCollector(options, new TestInfoFixture().testInfo);
    collector.observeContext(context.context);

    await collector.mark('after-login');
    const chunks = await collector.testEnd();

    const entries = chunks.flatMap(chunk => Object.values(chunk['test-1']!));
    expect(entries.map(performance => ({name: performance.name, metrics: [...performance.startMetrics, ...performance.stopMetrics].map(metric => metric.metric)}))).toStrictEqual([
      {name: 'after-login', metrics: [{usedJsHeapSize: 42}]},
      {name: 'after-login', metrics: [{usedJsHeapSize: 42}]},
      {name: ' > chromium > example.spec.ts > suite > test', metrics: [{usedJsHeapSize: 42}]},
    ]);
  });

  it('should nest a mark in the running step', async () => {
    const context = new BrowserContextFixture([new PageFixture('https://example.com')]);
    const collector = new PerformanceCollector(options, new TestInfoFixture().testInfo);
    collector.observeContext(context.context);

    await collector.stepBegin('outer');
    await collector.mark('x');
    await collector.stepEnd();
    const chunks = await collector.testEnd();

    const names = chunks.flatMap(chunk => Object.values(chunk['test-1']!).map(performance => performance.name));
    expect(names).toStrictEqual(['outer', 'outer > x', 'outer > x', 'outer', ' > chromium > example.spec.ts > suite > test']);
  });

  it('should report every mark of the same name as its own entry', async () => {
    vi.useFakeTimers({toFake: ['Date']});
    const context = new BrowserContextFixture([new PageFixture('https://example.com')]);
    const collector = new PerformanceCollector(options, new TestInfoFixture().testInfo);
    collector.observeContext(context.context);

    await collector.mark('x');
    await collector.mark('x');
    const chunks = await collector.testEnd();

    const markIds = chunks.flatMap(chunk => Object.entries(chunk['test-1']!).filter(([, performance]) => performance.name === 'x').map(([id]) => id));
    expect({entries: markIds.length, distinctIds: new Set(markIds).size}).toStrictEqual({entries: 4, distinctIds: 2});
  });

  it('should end a mark whose start failed, so later steps do not nest in it', async () => {
    const context = new BrowserContextFixture([new PageFixture('https://example.com')]);
    const collector = new PerformanceCollector(options, new TestInfoFixture().testInfo);
    collector.observeContext(context.context);
    vi.spyOn(collector['reporter'], 'onStepBegin').mockRejectedValueOnce(new Error('Target closed'));

    await expect(collector.mark('x')).rejects.toThrow('Target closed');
    await collector.stepBegin('after');
    await collector.stepEnd();
    const chunks = await collector.testEnd();

    const names = chunks.flatMap(chunk => Object.values(chunk['test-1']!).map(performance => performance.name));
    expect(names).toStrictEqual(['x', 'after', 'after', ' > chromium > example.spec.ts > suite > test']);
  });

  it('should measure marks with only pw:api selected, but not test.step()', async () => {
    const context = new BrowserContextFixture([new PageFixture('https://example.com')]);
    const collector = new PerformanceCollector({...options, steps: {categories: ['pw:api']}}, new TestInfoFixture().testInfo);
    collector.observeContext(context.context);

    await collector.stepBegin('plain');
    await collector.mark('x');
    await collector.stepEnd();
    const chunks = await collector.testEnd();

    const names = chunks.flatMap(chunk => Object.values(chunk['test-1']!).map(performance => performance.name));
    expect(names).toStrictEqual(['plain > x', 'plain > x', ' > chromium > example.spec.ts > suite > test']);
  });

  it('should drop a mark whose name does not match the title pattern', async () => {
    const context = new BrowserContextFixture([new PageFixture('https://example.com')]);
    const collector = new PerformanceCollector({...options, steps: {titlePattern: 'after-*'}}, new TestInfoFixture().testInfo);
    collector.observeContext(context.context);

    await collector.mark('after-login');
    await collector.mark('before-logout');
    const chunks = await collector.testEnd();

    const names = chunks.flatMap(chunk => Object.values(chunk['test-1']!).map(performance => performance.name));
    expect(names).toStrictEqual(['after-login', 'after-login', ' > chromium > example.spec.ts > suite > test']);
  });

  it('should start and stop the sampling of a zero-length mark', async () => {
    const samplingOptions: Options = {
      ...options,
      browsers: {
        chromium: {
          ...options.browsers.chromium,
          sampling: {metrics: [{samplingTimeoutInMilliseconds: 10, metric: new nativeChromiumObservers.usedJsHeapSize()}]},
        },
      },
    };
    const context = new BrowserContextFixture([new PageFixture('https://example.com')]);
    const collector = new PerformanceCollector(samplingOptions, new TestInfoFixture().testInfo);
    collector.observeContext(context.context);

    await collector.mark('x');
    const runningSamplers = collector['reporter']['samplingTimers']['intervals'].size;
    const chunks = await collector.testEnd();

    const names = chunks.flatMap(chunk => Object.values(chunk['test-1']!).map(performance => performance.name));
    expect({runningSamplers, names}).toStrictEqual({runningSamplers: 0, names: ['x', 'x', ' > chromium > example.spec.ts > suite > test']});
  });
});
