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
  mark: vi.fn(),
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
    public mark = mockCollector.mark;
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

  it('should not measure browsers without CDP sessions', async () => {
    const base = new PlaywrightTestFixture();
    const test = withPerformance(base.test, options);
    const [fixture] = base.collectorFixture;
    const testInfo = {attach: vi.fn()};

    await fixture({context: {}, browserName: 'firefox'}, async () => {
      await test.step('Open profile', async () => undefined);
    }, testInfo);

    expect(mockCollector.testBegin).not.toHaveBeenCalled();
    expect(mockCollector.stepBegin).not.toHaveBeenCalled();
    expect(testInfo.attach).not.toHaveBeenCalled();
  });

  it('should capture the state under its name on the collector of the test', async () => {
    const base = new PlaywrightTestFixture();
    withPerformance(base.test, options);
    const [collectorFixture] = base.collectorFixture;

    await collectorFixture({context: {}, browserName: 'chromium'}, async performanceCollector => {
      await base.captureStateFixture({performanceCollector}, async captureState => {
        await captureState('after-login');
      });
    }, {attach: vi.fn()});

    expect(mockCollector.mark.mock.calls).toStrictEqual([['after-login']]);
  });

  it('should resolve without capturing when the browser has no collector', async () => {
    const base = new PlaywrightTestFixture();
    withPerformance(base.test, options);
    const [collectorFixture] = base.collectorFixture;

    await collectorFixture({context: {}, browserName: 'firefox'}, async performanceCollector => {
      await base.captureStateFixture({performanceCollector}, async captureState => {
        await expect(captureState('after-login')).resolves.toBeUndefined();
      });
    }, {attach: vi.fn()});

    expect(mockCollector.mark).not.toHaveBeenCalled();
  });

  it('should resolve only after the collector measured the state', async () => {
    const base = new PlaywrightTestFixture();
    withPerformance(base.test, options);
    const [collectorFixture] = base.collectorFixture;
    const events: string[] = [];
    mockCollector.mark.mockImplementationOnce(async () => {
      await Promise.resolve();
      events.push('measured');
    });

    await collectorFixture({context: {}, browserName: 'chromium'}, async performanceCollector => {
      await base.captureStateFixture({performanceCollector}, async captureState => {
        await captureState('after-login');
        events.push('resolved');
      });
    }, {attach: vi.fn()});

    expect(events).toStrictEqual(['measured', 'resolved']);
  });

  it('should capture the state inside the running step', async () => {
    const base = new PlaywrightTestFixture();
    const test = withPerformance(base.test, options);
    const [collectorFixture] = base.collectorFixture;
    const calls: string[] = [];
    mockCollector.stepBegin.mockImplementationOnce(() => calls.push('stepBegin'));
    mockCollector.mark.mockImplementationOnce(() => calls.push('mark'));
    mockCollector.stepEnd.mockImplementationOnce(() => calls.push('stepEnd'));
    const logIn = async (captureState: (name: string) => Promise<void>): Promise<void> => {
      await test.step('Log in', async () => captureState('after-login'));
    };

    await collectorFixture({context: {}, browserName: 'chromium'}, async performanceCollector => {
      await base.captureStateFixture({performanceCollector}, logIn);
    }, {attach: vi.fn()});

    expect(calls).toStrictEqual(['stepBegin', 'mark', 'stepEnd']);
  });

  it('should not capture the state once the test released its collector', async () => {
    const base = new PlaywrightTestFixture();
    withPerformance(base.test, options);
    const [collectorFixture] = base.collectorFixture;
    let lateCaptureState: ((name: string) => Promise<void>) | undefined;

    await collectorFixture({context: {}, browserName: 'chromium'}, async performanceCollector => {
      await base.captureStateFixture({performanceCollector}, async captureState => {
        lateCaptureState = captureState;
      });
    }, {attach: vi.fn()});
    await lateCaptureState?.('too-late');

    expect({captured: lateCaptureState !== undefined, marks: mockCollector.mark.mock.calls}).toStrictEqual({captured: true, marks: []});
  });
});
