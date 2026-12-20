import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import {
  type Options,
} from '@test-metrics/metrics-engine';
import {
  PerformanceCollector,
} from '../../collectors/performance/performance.collector';
import {
  withPerformance,
} from './with-performance.extension';
import {
  PlaywrightTestFixture,
} from './with-performance.extension.fixture';

const mockCollector = {
  observeContext: vi.fn(),
  testBegin: vi.fn(),
  testEnd: vi.fn(),
  stepBegin: vi.fn(),
  stepEnd: vi.fn(),
};

vi.mock('../../collectors/performance/performance.collector', () => ({
  // Vitest calls the implementation with `new`, which an arrow function refuses
  // eslint-disable-next-line @typescript-eslint/naming-convention -- mirrors the class name of the mocked module
  PerformanceCollector: vi.fn(class {
    public observeContext = mockCollector.observeContext;
    public testBegin = mockCollector.testBegin;
    public testEnd = mockCollector.testEnd;
    public stepBegin = mockCollector.stepBegin;
    public stepEnd = mockCollector.stepEnd;
  }),
}));

const options: Options = {deleteOnFailure: false, mode: 'fixture', browsers: {}};

describe('withPerformance', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCollector.testEnd.mockResolvedValue([{case: {}}]);
  });

  it('should measure the test and its steps in chromium and attach the measurements', async () => {
    const base = new PlaywrightTestFixture();
    const test = withPerformance(base.test, options);
    const [fixture, settings] = base.collectorFixture;
    const testInfo = {attach: vi.fn()};
    const context = {};

    let stepResult: string | undefined;
    await fixture({context, browserName: 'chromium'}, async () => {
      stepResult = await test.step('Open profile', async () => 'done');
    }, testInfo);

    expect({settings, stepResult}).toStrictEqual({settings: {auto: true}, stepResult: 'done'});
    expect({
      observed: mockCollector.observeContext.mock.calls,
      testBegins: mockCollector.testBegin.mock.calls.length,
      stepBegins: mockCollector.stepBegin.mock.calls,
      stepEnds: mockCollector.stepEnd.mock.calls.length,
    }).toStrictEqual({
      observed: [[context]], testBegins: 1, stepBegins: [['Open profile']], stepEnds: 1,
    });
    expect(testInfo.attach).toHaveBeenCalledWith('playwright-performance-reporter', {body: '[{"case":{}}]', contentType: 'application/json'});
    await test.step.skip('Skipped', async () => {});
    expect(base.step.skip).toHaveBeenCalledWith('Skipped', expect.any(Function));
  });

  it('should hand out the API request context wrapped by the collector', async () => {
    const base = new PlaywrightTestFixture();
    withPerformance(base.test, options);
    const request = {};
    const wrapped = {};
    const wrapApiRequest = vi.fn(() => wrapped);
    const use = vi.fn();

    await base.requestFixture({request, performanceCollector: {wrapApiRequest}}, use);

    expect({wrapped: wrapApiRequest.mock.calls, used: use.mock.calls}).toStrictEqual({wrapped: [[request]], used: [[wrapped]]});
  });

  it('should reject a test type that does not extend its base', () => {
    const base = new PlaywrightTestFixture(false);

    expect(() => withPerformance(base.test, options)).toThrow('lost the fixtures of its base');
  });

  it('should end the step and attach the measurements when the step or test fails', async () => {
    const base = new PlaywrightTestFixture();
    const test = withPerformance(base.test, options);
    const [fixture] = base.collectorFixture;
    const testInfo = {attach: vi.fn()};

    await expect(fixture({context: {}, browserName: 'chromium'}, async () => {
      await test.step('Failing step', async () => {
        throw new Error('assertion failed');
      });
    }, testInfo)).rejects.toThrow('assertion failed');

    expect(mockCollector.stepEnd).toHaveBeenCalled();
    expect(testInfo.attach).toHaveBeenCalled();
  });

  it.each(['firefox', 'webkit'])('should measure %s through the collector of its browser', async browserName => {
    const base = new PlaywrightTestFixture();
    const test = withPerformance(base.test, options);
    const [fixture] = base.collectorFixture;
    const testInfo = {attach: vi.fn()};

    await fixture({context: {}, browserName}, async () => {
      await test.step('Open profile', async () => undefined);
    }, testInfo);

    expect(PerformanceCollector).toHaveBeenCalledWith(options, testInfo, browserName);
    expect(mockCollector.testBegin).toHaveBeenCalled();
    expect(mockCollector.stepBegin).toHaveBeenCalledWith('Open profile');
    expect(testInfo.attach).toHaveBeenCalledWith('playwright-performance-reporter', {body: '[{"case":{}}]', contentType: 'application/json'});
  });
});
