import {
  Buffer,
} from 'node:buffer';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type Mock,
  type MockInstance,
  vi,
} from 'vitest';
import {
  type FullConfig,
  type FullProject,
  type FullResult,
  type Suite,
  type TestCase,
  type TestResult,
  type TestStep,
} from '@playwright/test/reporter';
import {
  type PresenterWriter,
  type BudgetResolutionInput,
  type BudgetRule,
  type BudgetRuleResolution,
  Logger,
  testCaseParent,
} from '@test-metrics/core';
import {
  type ChromiumMetricObserver,
  ChromiumSessionClient,
  type Options,
} from '@test-metrics/metrics-engine';
import {
  ChromiumCDPFixture,
  MetricsEngineFixture,
} from '@test-metrics/metrics-engine/fixtures';
import {
  type ReportedTestCase,
} from '../types/reporter.interfaces';
import PlaywrightPerformanceReporter, {
  nativeChromiumObservers,
  nativePresenters,
} from '..';
import {
  FullConfigFixture,
} from './playwright.reporter.fixture';

const mockSuite: Suite = {
  allTests(): TestCase[] {
    return [mockTestCase];
  },
  entries(): Array<TestCase | Suite> {
    return [mockTestCase];
  },
  project(): FullProject | undefined {
    return undefined;
  },
  titlePath(): string[] {
    return ['path'];
  },
  suites: [],
  tests: [],
  title: '',
  type: 'project',
};

const mockTestCaseRoot: TestCase = {
  ok(): boolean {
    return true;
  },
  outcome(): 'skipped' | 'expected' | 'unexpected' | 'flaky' {
    return 'expected';
  },
  titlePath(): string[] {
    return ['title', 'path'];
  },
  annotations: [],
  expectedStatus: 'passed',
  id: '',
  location: {
    column: 0,
    file: 'file/path',
    line: 0,
  },
  parent: mockSuite,
  repeatEachIndex: 0,
  results: [],
  retries: 0,
  tags: [],
  timeout: 0,
  title: '',
  type: 'test',
};

const mockTestCase: TestCase = {
  ok(): boolean {
    return true;
  },
  outcome(): 'skipped' | 'expected' | 'unexpected' | 'flaky' {
    return 'expected';
  },
  titlePath(): string[] {
    return ['title', 'path'];
  },
  annotations: [],
  expectedStatus: 'passed',
  id: '1f',
  location: {
    column: 0,
    file: 'file/path',
    line: 0,
  },
  parent: mockSuite,
  repeatEachIndex: 0,
  results: [],
  retries: 0,
  tags: [],
  timeout: 0,
  title: 'Parent Test Case',
  type: 'test',
};

const mockTestStep: TestStep = {
  annotations: [],
  attachments: [],
  titlePath(): string[] {
    return ['file', 'path'];
  },
  category: 'test.step',
  duration: 0,
  startTime: new Date(0),
  steps: [],
  title: 'Child Test Step',
};

const mockTestStepEmptyStepName: TestStep = {
  annotations: [],
  attachments: [],
  titlePath(): string[] {
    return ['file', 'path'];
  },
  category: '',
  duration: 0,
  startTime: new Date(0),
  steps: [],
  title: '',
};

const mockTestResult: TestResult = {
  annotations: [],
  attachments: [],
  duration: 0,
  errors: [],
  parallelIndex: 0,
  retry: 0,
  startTime: new Date(0),
  status: 'skipped',
  stderr: [],
  stdout: [],
  steps: [],
  workerIndex: 0,
};

vi.useFakeTimers();
vi.spyOn(globalThis, 'setInterval');

const recordValue = (reporter: PlaywrightPerformanceReporter, name: string, value: number, testName = name) => {
  const ledger = reporter['budgetLedger'];
  ledger.nameTest(name, testName);
  ledger.record([{
    [name]: {
      [testCaseParent]: {
        name, startMetrics: [], stopMetrics: [{metric: {value}}], samplingMetrics: [], startMeasurement: 0, endMeasurement: 0,
      },
    },
  }]);
};

describe('Playwright Performance Reporter', () => {
  let options: Options;
  let playwrightPerformanceReporter: PlaywrightPerformanceReporter;
  let mockMetricsEngine: MetricsEngineFixture;
  let presenterWrite: Mock<PresenterWriter['write']>;
  let presenterClose: Mock<PresenterWriter['close']>;

  beforeEach(() => {
    // Off by default, or a CI run on GitHub Actions would print the annotations of the budget specs
    vi.stubEnv('GITHUB_ACTIONS', undefined);
    presenterWrite = vi.fn<PresenterWriter['write']>().mockResolvedValue(true);
    presenterClose = vi.fn<PresenterWriter['close']>().mockResolvedValue(true);
    const presenter: PresenterWriter = {
      write: presenterWrite,
      close: presenterClose,
      delete: vi.fn().mockResolvedValue(true),
    };
    options = {
      deleteOnFailure: false,
      presenters: [presenter],
      browsers: {
        chromium: {
          onTest: {
            metrics: [new nativeChromiumObservers.usedJsHeapSize(), new nativeChromiumObservers.totalJsHeapSize()],
          },
        },
      },
    };
    playwrightPerformanceReporter = new PlaywrightPerformanceReporter(options);
    mockMetricsEngine = new MetricsEngineFixture();
    Object.assign(playwrightPerformanceReporter, {metricsEngine: mockMetricsEngine});
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('should create reporter with passed options', () => {
    expect(playwrightPerformanceReporter['options']).toStrictEqual(options);
  });

  it('should fall back to json chunk presenter when no presenters are passed', async () => {
    const cwd = process.cwd();
    const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'reporter-'));
    process.chdir(outputDir);
    try {
      const reporter = new PlaywrightPerformanceReporter({...options, presenters: undefined});
      const [presenter] = reporter['presenters'];
      await presenter!.close();

      expect(presenter).toBeInstanceOf(nativePresenters.jsonChunkPresenter);
      expect(fs.readdirSync(outputDir)).toStrictEqual([expect.stringMatching(/^performance-report-\d+\.json$/)]);
    } finally {
      process.chdir(cwd);
      fs.rmSync(outputDir, {recursive: true, force: true});
    }
  });

  describe('browserName', () => {
    it('should ignore metrics fetch when browser client is not setup for onTestBegin', async () => {
      mockMetricsEngine.getBrowser.mockReturnValue(undefined);
      const buildIdentifier = vi.fn();
      const createTestPerformance = vi.fn();
      const executeMetrics = vi.fn();
      Object.assign(playwrightPerformanceReporter, {buildIdentifier, createTestPerformance, executeMetrics});
      await playwrightPerformanceReporter.onTestBegin(mockTestCase, mockTestResult);

      expect(buildIdentifier).not.toHaveBeenCalled();
      expect(createTestPerformance).not.toHaveBeenCalled();
      expect(executeMetrics).not.toHaveBeenCalled();
    });

    it('should ignore metrics fetch when browser client is not setup for onTestEnd', async () => {
      mockMetricsEngine.getBrowser.mockReturnValue(undefined);
      const buildIdentifier = vi.fn();
      const createTestPerformance = vi.fn();
      const executeMetrics = vi.fn();
      Object.assign(playwrightPerformanceReporter, {buildIdentifier, createTestPerformance, executeMetrics});
      await playwrightPerformanceReporter.onTestEnd(mockTestCase, mockTestResult);

      expect(buildIdentifier).not.toHaveBeenCalled();
      expect(createTestPerformance).not.toHaveBeenCalled();
      expect(executeMetrics).not.toHaveBeenCalled();
    });

    it('should ignore metrics fetch when browser client is not setup for onStepBegin', async () => {
      mockMetricsEngine.getBrowser.mockReturnValue(undefined);
      const buildIdentifier = vi.fn();
      const createTestPerformance = vi.fn();
      const executeMetrics = vi.fn();
      Object.assign(playwrightPerformanceReporter, {buildIdentifier, createTestPerformance, executeMetrics});
      await playwrightPerformanceReporter.onStepBegin(mockTestCase, mockTestResult, mockTestStep);

      expect(buildIdentifier).not.toHaveBeenCalled();
      expect(createTestPerformance).not.toHaveBeenCalled();
      expect(executeMetrics).not.toHaveBeenCalled();
    });

    it('should ignore metrics fetch when browser client is not setup for onStepEnd', async () => {
      mockMetricsEngine.getBrowser.mockReturnValue(undefined);
      const buildIdentifier = vi.fn();
      const createTestPerformance = vi.fn();
      const executeMetrics = vi.fn();
      Object.assign(playwrightPerformanceReporter, {buildIdentifier, createTestPerformance, executeMetrics});
      await playwrightPerformanceReporter.onStepEnd(mockTestCase, mockTestResult, mockTestStep);

      expect(buildIdentifier).not.toHaveBeenCalled();
      expect(createTestPerformance).not.toHaveBeenCalled();
      expect(executeMetrics).not.toHaveBeenCalled();
    });
  });

  describe('buildIdentifier', () => {
    it('should skip TestPerformance creation when identifier is empty in onTestBegin', async () => {
      mockMetricsEngine.getBrowser.mockReturnValue('chromium');
      const createTestPerformance = vi.fn();
      const executeMetrics = vi.fn();
      Object.assign(playwrightPerformanceReporter, {createTestPerformance, executeMetrics});
      await playwrightPerformanceReporter.onTestBegin(mockTestCaseRoot, mockTestResult);

      expect(createTestPerformance).not.toHaveBeenCalled();
      expect(executeMetrics).not.toHaveBeenCalled();
    });

    it('should create TestPerformance when identifier is filled in onTestBegin', async () => {
      mockMetricsEngine.getBrowser.mockReturnValue('chromium');
      const createTestPerformance = vi.fn(() => ({}));
      const executeMetrics = vi.fn();
      Object.assign(playwrightPerformanceReporter, {createTestPerformance, executeMetrics});
      await playwrightPerformanceReporter.onTestBegin(mockTestCase, mockTestResult);

      expect(createTestPerformance).toHaveBeenCalledWith('1f', 'TEST_CASE_PARENT', 'title > path');
      expect(executeMetrics).toHaveBeenCalledWith({
        results: {}, caseId: '1f', stepId: 'TEST_CASE_PARENT', hook: 'onTest', browser: 'chromium',
      }, 'onStart');
    });

    it('should skip TestPerformance creation when identifier is empty in onTestEnd', async () => {
      mockMetricsEngine.getBrowser.mockReturnValue('chromium');
      const executeMetrics = vi.fn();
      Object.assign(playwrightPerformanceReporter, {executeMetrics});
      await playwrightPerformanceReporter.onTestEnd(mockTestCaseRoot, mockTestResult);

      expect(executeMetrics).not.toHaveBeenCalled();
    });

    it('should create TestPerformance when identifier is filled in onTestEnd', async () => {
      mockMetricsEngine.getBrowser.mockReturnValue('chromium');
      const executeMetrics = vi.fn();
      Object.assign(playwrightPerformanceReporter, {executeMetrics});
      await playwrightPerformanceReporter.onTestEnd(mockTestCase, mockTestResult);

      expect(executeMetrics).toHaveBeenCalledWith(expect.objectContaining({
        caseId: '1f', stepId: 'TEST_CASE_PARENT', hook: 'onTest', browser: 'chromium',
      }), 'onStop');
    });

    it('should skip TestPerformance creation when identifier is empty in onStepBegin', async () => {
      mockMetricsEngine.getBrowser.mockReturnValue('chromium');
      const createTestPerformance = vi.fn();
      const executeMetrics = vi.fn();
      Object.assign(playwrightPerformanceReporter, {createTestPerformance, executeMetrics});
      await playwrightPerformanceReporter.onStepBegin(mockTestCaseRoot, mockTestResult, mockTestStepEmptyStepName);

      expect(createTestPerformance).not.toHaveBeenCalled();
      expect(executeMetrics).not.toHaveBeenCalled();
    });

    it('should create TestPerformance when identifier is filled in onStepBegin', async () => {
      mockMetricsEngine.getBrowser.mockReturnValue('chromium');
      const createTestPerformance = vi.fn(() => ({}));
      const executeMetrics = vi.fn();
      Object.assign(playwrightPerformanceReporter, {createTestPerformance, executeMetrics});
      await playwrightPerformanceReporter.onStepBegin(mockTestCase, mockTestResult, mockTestStep);

      expect(createTestPerformance).toHaveBeenCalledWith('1f', expect.anything(), 'file > path');
      expect(executeMetrics).toHaveBeenCalledWith(expect.objectContaining({
        results: {}, caseId: '1f', hook: 'onTestStep', browser: 'chromium',
      }), 'onStart');
    });

    it('should skip TestPerformance creation when identifier is empty in onStepEnd', async () => {
      mockMetricsEngine.getBrowser.mockReturnValue('chromium');
      const executeMetrics = vi.fn();
      Object.assign(playwrightPerformanceReporter, {executeMetrics});
      await playwrightPerformanceReporter.onStepEnd(mockTestCaseRoot, mockTestResult, mockTestStepEmptyStepName);

      expect(executeMetrics).not.toHaveBeenCalled();
    });

    it('should create TestPerformance when identifier is filled in onStepEnd', async () => {
      mockMetricsEngine.getBrowser.mockReturnValue('chromium');
      const executeMetrics = vi.fn();
      Object.assign(playwrightPerformanceReporter, {executeMetrics});
      await playwrightPerformanceReporter.onStepEnd(mockTestCase, mockTestResult, mockTestStep);

      expect(executeMetrics).toHaveBeenCalledWith(expect.objectContaining({caseId: '1f', hook: 'onTestStep', browser: 'chromium'}), 'onStop');
    });
  });

  describe('buildTestPerformance and createTestPerformance', () => {
    it('should register new TestPerformance with given name', () => {
      const pivot = 'Test';
      const customTest = 'Test - Case';
      const customName = 'customName';
      const results = playwrightPerformanceReporter['createTestPerformance'](pivot, customTest, customName);

      expect(results[pivot]?.[customTest]).not.toBeUndefined();
    });
  });

  describe('executeMetrics', () => {
    afterEach(() => {
      Object.assign(playwrightPerformanceReporter, {options});
    });

    it('should propagate metrics to the metricsEngine', async () => {
      const pivot = 'Test';
      const customTest = 'Test - Case';
      const customName = 'customName';
      const results = playwrightPerformanceReporter['createTestPerformance'](pivot, customTest, customName);
      mockMetricsEngine.getMetric.mockReturnValue(Promise.resolve([{metric1: 123}]));
      await playwrightPerformanceReporter['executeMetrics']({
        results, caseId: pivot, stepId: customTest, hook: 'onTest', browser: 'chromium',
      }, 'onStart');
      expect(mockMetricsEngine.getMetric).toHaveBeenCalledTimes(2);
      expect(mockMetricsEngine.getMetric).toHaveBeenCalledWith(options.browsers.chromium?.onTest?.metrics[0], 'onStart');
      expect(mockMetricsEngine.getMetric).toHaveBeenCalledWith(options.browsers.chromium?.onTest?.metrics[1], 'onStart');
      expect(results[pivot]?.[customTest]?.startMetrics.length).toStrictEqual(2);
    });

    it('should ignore customMetrics if none are provided', async () => {
      const pivot = 'Test';
      const customTest = 'Test - Case';
      const customName = 'customName';
      const results = playwrightPerformanceReporter['createTestPerformance'](pivot, customTest, customName);
      await playwrightPerformanceReporter['executeMetrics']({
        results, caseId: pivot, stepId: customTest, hook: 'onTest', browser: 'chromium',
      }, 'onStart');
      await playwrightPerformanceReporter['executeMetrics']({
        results, caseId: pivot, stepId: customTest, hook: 'onTest', browser: 'chromium',
      }, 'onStop');

      expect(mockMetricsEngine.runCustomMetric).toHaveBeenCalledTimes(0);
    });

    it('should register sampling for static metrics and destroy afterwards', async () => {
      const pivot = 'Test';
      const customTest = 'Test - Case';
      const customName = 'customName';

      const optionsWithSamplingMetrics = {
        ...options,
        browsers: {
          ...options.browsers,
          chromium: {
            ...options.browsers.chromium,
            sampling: {
              metrics: [
                {
                  samplingTimeoutInMilliseconds: 10,
                  metric: new nativeChromiumObservers.usedJsHeapSize(),
                },
              ],
            },
          },
        },
      };
      Object.assign(playwrightPerformanceReporter['getWorkerOfCase']('1f'), {latestStepId: 'Test', latestCaseId: 'Case', latestName: 'Test'});
      Object.assign(playwrightPerformanceReporter, {options: optionsWithSamplingMetrics});
      mockMetricsEngine.getMetric.mockReturnValue(Promise.resolve([{metric1: 123}]));
      const results = playwrightPerformanceReporter['createTestPerformance'](pivot, customTest, customName);
      await playwrightPerformanceReporter['executeSamplingMetrics']({
        results, caseId: '1f', stepId: '2f', hook: 'onTest', browser: 'chromium',
      });

      expect(playwrightPerformanceReporter['samplingTimers']['intervals'].size).toStrictEqual(1);

      playwrightPerformanceReporter['samplingTimers'].stop({hook: 'onTest', caseId: '1f', stepId: '2f'});

      expect(playwrightPerformanceReporter['samplingTimers']['intervals'].size).toStrictEqual(0);

      expect(setInterval).toHaveBeenLastCalledWith(expect.any(Function), 10);
      vi.advanceTimersByTime(1000);
      vi.runAllTimers();
    });

    it('should clear every sampling interval of a test', async () => {
      const clearIntervalSpy = vi.spyOn(globalThis, 'clearInterval');
      Object.assign(playwrightPerformanceReporter, {
        options: {
          ...options,
          browsers: {
            chromium: {
              ...options.browsers.chromium,
              sampling: {
                metrics: [
                  {samplingTimeoutInMilliseconds: 10, metric: new nativeChromiumObservers.usedJsHeapSize()},
                  {samplingTimeoutInMilliseconds: 20, metric: new nativeChromiumObservers.totalJsHeapSize()},
                ],
              },
            },
          },
        },
      });
      const results = playwrightPerformanceReporter['createTestPerformance']('1f', '2f', 'name');
      await playwrightPerformanceReporter['executeSamplingMetrics']({
        results, caseId: '1f', stepId: '2f', hook: 'onTest', browser: 'chromium',
      });
      clearIntervalSpy.mockClear();

      playwrightPerformanceReporter['samplingTimers'].stop({hook: 'onTest', caseId: '1f', stepId: '2f'});

      expect(clearIntervalSpy).toHaveBeenCalledTimes(2);
      clearIntervalSpy.mockRestore();
    });

    it('should write a sample into the latest step of the worker without changing the results', async () => {
      const worker = playwrightPerformanceReporter['getWorkerOfCase']('1f');
      Object.assign(worker, {latestCaseId: '1f', latestStepId: '2f', latestName: 'step'});
      mockMetricsEngine.getMetric.mockResolvedValue([{metric: {usedHeap: 42}}]);
      const results = playwrightPerformanceReporter['createTestPerformance']('1f', testCaseParent, 'test');
      const metric = new nativeChromiumObservers.usedJsHeapSize();

      await playwrightPerformanceReporter['sampleMetric'](results, worker, metric);

      expect(mockMetricsEngine.getMetric).toHaveBeenCalledWith(metric, 'onSampling');
      expect(presenterWrite).toHaveBeenCalledTimes(1);
      const [written] = presenterWrite.mock.calls[0]!;
      expect(written['1f']?.['2f']).toMatchObject({name: 'step', samplingMetrics: [{metric: {usedHeap: 42}}], endMeasurementOffset: 0});
      expect(written['1f']?.['2f']?.endMeasurement).toBeTypeOf('number');
      // The sample goes into a copy, the results keep only the test
      expect({test: written['1f']?.[testCaseParent], step: results['1f']?.['2f']}).toStrictEqual({test: results['1f']![testCaseParent], step: undefined});
    });

    it('should not write a sample without a measurement or an active test or step', async () => {
      const worker = playwrightPerformanceReporter['getWorkerOfCase']('1f');
      const results = playwrightPerformanceReporter['createTestPerformance']('1f', '2f', 'step');
      const metric = new nativeChromiumObservers.usedJsHeapSize();

      mockMetricsEngine.getMetric.mockResolvedValue([{metric: {usedHeap: 42}}]);
      await playwrightPerformanceReporter['sampleMetric'](results, worker, metric);

      Object.assign(worker, {latestCaseId: '1f', latestStepId: '2f', latestName: 'step'});
      mockMetricsEngine.getMetric.mockResolvedValue(undefined);
      await playwrightPerformanceReporter['sampleMetric'](results, worker, metric);

      expect(presenterWrite).not.toHaveBeenCalled();
    });

    it('should not propagate tests to the metricsEngine if no metrics are registered', () => {
      const pivot = 'Test';
      const customTest = 'Test - Case';
      const customName = 'customName';
      const results = playwrightPerformanceReporter['createTestPerformance'](pivot, customTest, customName);
      void playwrightPerformanceReporter['executeMetrics']({
        results, caseId: pivot, stepId: customTest, hook: 'onTest', browser: 'firefox',
      }, 'onStart');

      expect(mockMetricsEngine.getMetric).not.toHaveBeenCalled();
      expect(mockMetricsEngine.runCustomMetric).not.toHaveBeenCalled();
    });
  });

  describe('hook order', () => {
    it('should start a step only after the previous hook finished measuring', async () => {
      mockMetricsEngine.getBrowser.mockReturnValue('chromium');
      const calls: string[] = [];
      let finishStop = () => {};
      // The stop of a step measures until the test lets it finish
      const measuring: Record<string, () => Promise<void>> = {
        onStop: async () => new Promise<void>(resolve => {
          finishStop = resolve;
        }),
      };
      const executeMetrics = vi.fn(async (_target: unknown, hookOrder: string) => {
        calls.push(`${hookOrder}:begin`);
        await measuring[hookOrder]?.();

        calls.push(`${hookOrder}:end`);
      });
      Object.assign(playwrightPerformanceReporter, {executeMetrics});

      const stepEnd = playwrightPerformanceReporter.onStepEnd(mockTestCase, mockTestResult, mockTestStep);
      const stepBegin = playwrightPerformanceReporter.onStepBegin(mockTestCase, mockTestResult, mockTestStep);
      await Promise.resolve();
      await Promise.resolve();

      expect(calls).toStrictEqual(['onStop:begin']);

      finishStop();
      await Promise.all([stepEnd, stepBegin]);

      expect(calls).toStrictEqual(['onStop:begin', 'onStop:end', 'onStart:begin', 'onStart:end', 'onSampling:begin', 'onSampling:end']);
    });

    it('should end nested steps concurrently and end the test after them', async () => {
      mockMetricsEngine.getBrowser.mockReturnValue('chromium');
      const flushMicrotasks = async () => {
        for (let index = 0; index < 20; index++) {
          // eslint-disable-next-line no-await-in-loop -- each turn of the loop flushes one microtask
          await Promise.resolve();
        }
      };

      const calls: string[] = [];
      const pending: Array<() => void> = [];
      const executeMetrics = vi.fn(async ({stepId, hook}: {stepId: string; hook: string}) => {
        calls.push(`${hook}:${stepId}`);
        await new Promise<void>(resolve => {
          pending.push(resolve);
        });
      });
      Object.assign(playwrightPerformanceReporter, {executeMetrics});
      const outer: TestStep = {...mockTestStep, titlePath: () => ['outer']};
      const inner: TestStep = {...mockTestStep, titlePath: () => ['outer', 'inner']};

      const hooks = [
        playwrightPerformanceReporter.onStepEnd(mockTestCase, mockTestResult, inner),
        playwrightPerformanceReporter.onStepEnd(mockTestCase, mockTestResult, outer),
        playwrightPerformanceReporter.onTestEnd(mockTestCase, mockTestResult),
      ];
      await flushMicrotasks();

      expect(calls).toHaveLength(2);

      for (const resolve of pending.splice(0)) {
        resolve();
      }

      await flushMicrotasks();
      expect(calls).toHaveLength(3);
      expect(calls[2]).toBe('onTest:TEST_CASE_PARENT');
      pending[0]!();
      await Promise.all(hooks);
    });

    it('should run the next hook when a hook failed', async () => {
      mockMetricsEngine.getBrowser.mockReturnValue('chromium');
      const executeMetrics = vi.fn()
        .mockRejectedValueOnce(new Error('failed'))
        .mockResolvedValue(undefined);
      Object.assign(playwrightPerformanceReporter, {executeMetrics});

      await expect(playwrightPerformanceReporter.onStepEnd(mockTestCase, mockTestResult, mockTestStep)).rejects.toThrow('failed');
      await playwrightPerformanceReporter.onStepEnd(mockTestCase, mockTestResult, mockTestStep);

      expect(executeMetrics).toHaveBeenCalledTimes(2);
    });

    it('should close the presenters after the running hooks finished', async () => {
      mockMetricsEngine.getBrowser.mockReturnValue('chromium');
      let finishStop = () => {};
      const executeMetrics = vi.fn(async () => new Promise<void>(resolve => {
        finishStop = resolve;
      }));
      Object.assign(playwrightPerformanceReporter, {executeMetrics});

      void playwrightPerformanceReporter.onTestEnd(mockTestCase, mockTestResult);
      const end = playwrightPerformanceReporter.onEnd({status: 'passed', startTime: new Date(0), duration: 0});
      await Promise.resolve();
      await Promise.resolve();

      expect(presenterClose).not.toHaveBeenCalled();

      finishStop();
      await end;

      expect(presenterWrite).toHaveBeenCalled();
      expect(presenterClose).toHaveBeenCalled();
    });
  });

  describe('closed connection', () => {
    it('should end the run and write the report if the connection closes while a trace stops', async () => {
      const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'reporter-'));
      vi.spyOn(Logger, 'info').mockImplementation(() => {});
      const warningSpy = vi.spyOn(Logger, 'warning').mockImplementation(() => {});
      try {
        const reporter = new PlaywrightPerformanceReporter({
          ...options,
          presenters: [new nativePresenters.jsonChunkPresenter({outputDir, outputFile: 'report.json'})],
          browsers: {chromium: {onTest: {metrics: [new nativeChromiumObservers.traceCapture({outputDir})]}}},
        });
        const page = new ChromiumCDPFixture();
        // Chrome answers the command, but the connection closes before the trace is completed
        page.Tracing.end.mockImplementation(async () => {
          page.disconnect();
          return {};
        });
        const browserClient = new ChromiumSessionClient();
        browserClient.addTarget({id: 'page-1', type: 'page', url: 'http://localhost/'}, page.client);
        reporter.useBrowserClient(browserClient);

        await reporter.onTestBegin(mockTestCase, mockTestResult);
        // Playwright doesn't await the hook, so only onEnd waits for it
        void reporter.onTestEnd(mockTestCase, mockTestResult);
        const result = await reporter.onEnd({status: 'passed', startTime: new Date(0), duration: 0});

        const report: unknown = JSON.parse(fs.readFileSync(path.join(outputDir, 'report.json'), 'utf8'));
        expect(result).toStrictEqual({status: 'passed'});
        expect(report).toMatchObject([{[mockTestCase.id]: {[testCaseParent]: {startMetrics: [{}]}}}, {[mockTestCase.id]: {[testCaseParent]: {stopMetrics: []}}}]);
        expect(warningSpy.mock.calls).toStrictEqual([[
          'Failed to fetch metric traceCapture in onStop for target',
          'page-1',
          'Error: TraceCaptureObserver.onStop command failed: Error: Target disconnected before the trace was completed',
        ]]);
      } finally {
        vi.mocked(Logger.info).mockRestore();
        warningSpy.mockRestore();
        fs.rmSync(outputDir, {recursive: true, force: true});
      }
    });
  });

  describe('budgets', () => {
    let presenter: {write: Mock; close: Mock; delete: Mock};
    let errorSpy: MockInstance;
    let warningSpy: MockInstance;

    const createReporter = (budgets: Options['budgets']) => {
      const reporter = new PlaywrightPerformanceReporter({...options, presenters: [presenter], budgets});
      Object.assign(reporter, {metricsEngine: mockMetricsEngine});
      return reporter;
    };

    const buildResult = (status: FullResult['status']): FullResult => ({status, startTime: new Date(0), duration: 0});

    beforeEach(() => {
      presenter = {
        write: vi.fn().mockResolvedValue(true),
        close: vi.fn().mockResolvedValue(true),
        delete: vi.fn().mockResolvedValue(true),
      };
      errorSpy = vi.spyOn(Logger, 'error').mockImplementation(() => {});
      warningSpy = vi.spyOn(Logger, 'warning').mockImplementation(() => {});
      vi.spyOn(Logger, 'info').mockImplementation(() => {});
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it.each<[string, BudgetRule, string]>([
      ['neither max nor min', {metric: 'value'}, 'at least one of "max" or "min" is required'],
      ['max less than min', {metric: 'value', max: 1, min: 2}, '"max" must not be less than "min"'],
      ['empty metric', {metric: '', max: 1}, '"metric" must be a non-empty string'],
    ])('should throw on invalid rule with %s', (_, rule, message) => {
      expect(() => createReporter({rules: [rule]})).toThrow(message);
    });

    it('should capture final metrics in onTestEnd and onStepEnd', async () => {
      const reporter = createReporter({rules: [{metric: 'largestContentfulPaint', max: 2500}]});
      mockMetricsEngine.getBrowser.mockReturnValue('chromium');
      mockMetricsEngine.getMetric.mockResolvedValue([{metric: {largestContentfulPaint: 3000, heap: 'large'}}]);
      reporter['options'].browsers.chromium!.onTestStep = {metrics: [new nativeChromiumObservers.usedJsHeapSize()]};

      await reporter.onTestEnd(mockTestCase, mockTestResult);
      await reporter.onStepEnd(mockTestCase, mockTestResult, mockTestStep);

      expect(reporter['budgetLedger']['samples']).toStrictEqual([
        {name: 'title > path', testName: undefined, metric: {largestContentfulPaint: 3000}},
        {name: 'title > path', testName: undefined, metric: {largestContentfulPaint: 3000}},
        {name: 'file > path', testName: undefined, metric: {largestContentfulPaint: 3000}},
      ]);
    });

    it('should not capture metrics without budgets', async () => {
      const reporter = createReporter(undefined);
      mockMetricsEngine.getBrowser.mockReturnValue('chromium');
      mockMetricsEngine.getMetric.mockResolvedValue([{metric: {largestContentfulPaint: 3000}}]);

      await reporter.onTestEnd(mockTestCase, mockTestResult);

      expect(reporter['budgetLedger']['samples']).toHaveLength(0);
    });

    it('should fail the run on violation', async () => {
      const reporter = createReporter({rules: [{metric: 'value', max: 5}]});
      recordValue(reporter, 'X', 10);
      const result = buildResult('passed');

      expect(await reporter.onEnd(result)).toStrictEqual({status: 'failed'});
      expect(result.status).toStrictEqual('failed');
      expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('Budget violation'));
    });

    it('should keep the run passing when budgets are satisfied', async () => {
      const reporter = createReporter({rules: [{metric: 'value', max: 50}]});
      recordValue(reporter, 'X', 10);
      const result = buildResult('passed');

      expect(await reporter.onEnd(result)).toStrictEqual({status: 'passed'});
      expect(errorSpy).not.toHaveBeenCalled();
    });

    it('should skip evaluation without budgets', async () => {
      const reporter = createReporter(undefined);

      expect(await reporter.onEnd(buildResult('passed'))).toStrictEqual({status: 'passed'});
    });

    it('should only warn on violation with onViolation warn', async () => {
      const reporter = createReporter({rules: [{metric: 'value', max: 5}], onViolation: 'warn'});
      recordValue(reporter, 'X', 10);
      const result = buildResult('passed');

      await reporter.onEnd(result);

      expect(result.status).toStrictEqual('passed');
      expect(warningSpy).toHaveBeenCalledWith(expect.stringContaining('Budget violation'));
    });

    it('should not override an interrupted run', async () => {
      const reporter = createReporter({rules: [{metric: 'value', max: 5}]});
      recordValue(reporter, 'X', 10);
      const result = buildResult('interrupted');

      await reporter.onEnd(result);

      expect(result.status).toStrictEqual('interrupted');
    });

    it('should enforce budgets when closing presenters fails', async () => {
      presenter.close.mockRejectedValue(new Error('close failed'));
      const reporter = createReporter({rules: [{metric: 'value', max: 5}]});
      recordValue(reporter, 'X', 10);
      const result = buildResult('passed');

      expect(await reporter.onEnd(result)).toStrictEqual({status: 'failed'});
      expect(errorSpy).toHaveBeenCalledWith('Error writing report');
    });

    it('should delete reports on violation when deleteOnFailure is enabled', async () => {
      options.deleteOnFailure = true;
      const reporter = createReporter({rules: [{metric: 'value', max: 5}]});
      recordValue(reporter, 'X', 10);

      await reporter.onEnd(buildResult('passed'));

      expect(presenter.delete).toHaveBeenCalled();
    });

    describe('annotations', () => {
      let rawSpy: MockInstance;

      beforeEach(() => {
        rawSpy = vi.spyOn(Logger, 'raw').mockImplementation(() => {});
      });

      it('should annotate a failing violation as an error by default on GitHub Actions and still fail the run', async () => {
        vi.stubEnv('GITHUB_ACTIONS', 'true');
        const reporter = createReporter({rules: [{metric: 'value', max: 5}]});
        recordValue(reporter, 'X', 10);

        expect({result: await reporter.onEnd(buildResult('passed')), annotations: rawSpy.mock.calls}).toStrictEqual({
          result: {status: 'failed'},
          annotations: [['::error title=Budget violation::Budget violation: metric "value" = 10 > 5 (count) (test: "X")']],
        });
      });

      it.each<[string, string | undefined]>([
        ['unset', undefined],
        ['false', 'false'],
      ])('should not annotate by default with GITHUB_ACTIONS %s', async (_, githubActions) => {
        vi.stubEnv('GITHUB_ACTIONS', githubActions);
        const reporter = createReporter({rules: [{metric: 'value', max: 5}]});
        recordValue(reporter, 'X', 10);

        await reporter.onEnd(buildResult('passed'));

        expect(rawSpy).not.toHaveBeenCalled();
      });

      it('should not annotate on GitHub Actions with annotate false', async () => {
        vi.stubEnv('GITHUB_ACTIONS', 'true');
        const reporter = createReporter({rules: [{metric: 'value', max: 5}], annotate: false});
        recordValue(reporter, 'X', 10);

        await reporter.onEnd(buildResult('passed'));

        expect(rawSpy).not.toHaveBeenCalled();
      });

      it('should annotate a violation as a warning with onViolation warn and keep the run passing', async () => {
        vi.stubEnv('GITHUB_ACTIONS', 'true');
        const reporter = createReporter({rules: [{metric: 'value', max: 5}], onViolation: 'warn'});
        recordValue(reporter, 'X', 10);

        expect({result: await reporter.onEnd(buildResult('passed')), annotations: rawSpy.mock.calls}).toStrictEqual({
          result: {status: 'passed'},
          annotations: [['::warning title=Budget violation::Budget violation: metric "value" = 10 > 5 (count) (test: "X")']],
        });
      });

      it('should annotate a skipped relative rule as a notice on GitHub Actions', async () => {
        vi.stubEnv('GITHUB_ACTIONS', 'true');
        const reporter = createReporter({rules: [{metric: 'value', relative: {max: 0.1}}]});
        recordValue(reporter, 'X', 12, 'T');

        expect({result: await reporter.onEnd(buildResult('passed')), annotations: rawSpy.mock.calls}).toStrictEqual({
          result: {status: 'passed'},
          annotations: [[
            '::notice title=Budget skipped::Budget rule skipped: metric "value" relative to the baseline has no baseline under "unthrottled": '
            + 'No presenter resolves baselines, configure the comparisonPresenter (test: "T > X")',
          ]],
        });
      });

      it('should not annotate on GitHub Actions when the evaluation fails', async () => {
        vi.stubEnv('GITHUB_ACTIONS', 'true');
        const reporter = createReporter({rules: [{metric: 'value', max: 5}]});
        // @ts-expect-error -- a broken sample, which fails the evaluation
        reporter['budgetLedger']['samples'].push(null);

        await reporter.onEnd(buildResult('passed'));

        expect(errorSpy).toHaveBeenCalledWith('Error evaluating budgets', expect.any(String));
        expect(rawSpy).not.toHaveBeenCalled();
      });
    });

    describe('relative rules', () => {
      const relativeRule: BudgetRule = {metric: 'value', relative: {max: 0.1}};
      const resolution = (value: number | undefined, runs = 5): BudgetRuleResolution => ({
        condition: 'unthrottled', minBaselineRuns: 3, baselines: [{identity: {name: 'X', testName: 'T'}, value, runs}],
      });

      const createResolvingReporter = (resolveBudgetRules: NonNullable<PresenterWriter['resolveBudgetRules']>, onViolation?: 'fail' | 'warn') => {
        const calls: string[] = [];
        const resolver = {
          ...presenter,
          close: vi.fn(async () => {
            calls.push('close');
            return true;
          }),
          resolveBudgetRules: vi.fn(async (input: BudgetResolutionInput) => {
            calls.push('resolve');
            return resolveBudgetRules(input);
          }),
          onBudgetViolations: vi.fn(async () => {
            calls.push('violations');
          }),
          onBudgetSkipped: vi.fn(async () => {
            calls.push('skipped');
          }),
        } satisfies PresenterWriter;
        const reporter = new PlaywrightPerformanceReporter({
          ...options, presenters: [resolver], budgets: {rules: [relativeRule, {metric: 'value', max: 100}], onViolation},
        });
        recordValue(reporter, 'X', 12, 'T');
        return {reporter, resolver, calls};
      };

      it('should resolve the baselines before evaluating and fail on a relative violation', async () => {
        const {reporter, resolver, calls} = createResolvingReporter(async () => [resolution(10), undefined]);
        const result = buildResult('passed');

        expect({result: await reporter.onEnd(result), calls}).toStrictEqual({result: {status: 'failed'}, calls: ['resolve', 'violations', 'skipped', 'close']});
        expect(resolver.resolveBudgetRules).toHaveBeenCalledWith({
          rules: [relativeRule, {metric: 'value', max: 100}],
          samples: [{name: 'X', testName: 'T', metric: {value: 12}}],
          condition: 'unthrottled',
        });
        expect(resolver.onBudgetViolations).toHaveBeenCalledWith([{
          metric: 'value',
          name: 'X',
          actual: 12,
          limit: 11,
          direction: 'max',
          unit: 'count',
          relative: {
            baseline: 10, allowed: 0.1, change: 0.2, condition: 'unthrottled', baselineRuns: 5,
          },
        }]);
        expect(resolver.onBudgetSkipped).toHaveBeenCalledWith([]);
        expect(errorSpy).toHaveBeenCalledWith('Budget violation: metric "value" = 12 > 11 (count) (baseline 10 + 10% allowed, change +20%, median of 5 run(s) under "unthrottled") (test: "X")');
      });

      it('should only warn on a relative violation with onViolation warn', async () => {
        const {reporter} = createResolvingReporter(async () => [resolution(10), undefined], 'warn');
        const result = buildResult('passed');

        expect(await reporter.onEnd(result)).toStrictEqual({status: 'passed'});
        expect(warningSpy).toHaveBeenCalledWith(expect.stringMatching(/^Budget violation: .* \(baseline 10 \+ 10% allowed/));
      });

      it('should fail a positive value against a baseline of 0 without a percentage change', async () => {
        const {reporter, resolver} = createResolvingReporter(async () => [resolution(0), undefined]);

        expect(await reporter.onEnd(buildResult('passed'))).toStrictEqual({status: 'failed'});
        expect(resolver.onBudgetViolations).toHaveBeenCalledWith([expect.objectContaining({
          actual: 12,
          limit: 0,
          relative: {
            baseline: 0, allowed: 0.1, change: undefined, condition: 'unthrottled', baselineRuns: 5,
          },
        })]);
        expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('change undefined for a baseline of 0'));
      });

      it('should skip a test or step without baseline visibly and keep the run passing', async () => {
        const {reporter, resolver} = createResolvingReporter(async () => [resolution(undefined, 2), undefined]);

        expect(await reporter.onEnd(buildResult('passed'))).toStrictEqual({status: 'passed'});
        expect(resolver.onBudgetViolations).toHaveBeenCalledWith([]);
        expect(resolver.onBudgetSkipped).toHaveBeenCalledWith([expect.objectContaining({
          metric: 'value', name: 'X', testName: 'T', condition: 'unthrottled', baselineRuns: 2, minBaselineRuns: 3,
        })]);
        expect(warningSpy).toHaveBeenCalledWith('Budget rule skipped: metric "value" relative to the baseline has 2 of 3 required baseline run(s) under "unthrottled" (test: "T > X")');
      });

      it('should skip relative rules visibly without a presenter that resolves baselines', async () => {
        const onBudgetSkipped = vi.fn(async () => {});
        const reporter = createReporter({rules: [relativeRule, {metric: 'value', max: 5}]});
        Object.assign(presenter, {onBudgetSkipped});
        recordValue(reporter, 'X', 12, 'T');

        expect(await reporter.onEnd(buildResult('passed'))).toStrictEqual({status: 'failed'});
        expect(onBudgetSkipped).toHaveBeenCalledWith([expect.objectContaining({
          metric: 'value', condition: 'unthrottled', baselineRuns: 0, reason: 'No presenter resolves baselines, configure the comparisonPresenter',
        })]);
        expect(warningSpy).toHaveBeenCalledWith(expect.stringContaining('Budget rule skipped: metric "value"'));
      });

      it('should enforce static rules and report skips when resolving fails', async () => {
        const {reporter, resolver, calls} = createResolvingReporter(async () => {
          throw new Error('history unreadable');
        });
        recordValue(reporter, 'Y', 200);

        expect(await reporter.onEnd(buildResult('passed'))).toStrictEqual({status: 'failed'});
        expect(calls).toStrictEqual(['resolve', 'violations', 'skipped', 'close']);
        expect(resolver.onBudgetViolations).toHaveBeenCalledWith([expect.objectContaining({name: 'Y', limit: 100})]);
        const reason = 'Resolving the baselines failed: Error: history unreadable';
        expect(resolver.onBudgetSkipped).toHaveBeenCalledWith([expect.objectContaining({name: 'X', reason}), expect.objectContaining({name: 'Y', reason})]);
      });

      it('should not resolve baselines without relative rules', async () => {
        const resolveBudgetRules = vi.fn();
        Object.assign(presenter, {resolveBudgetRules});
        const reporter = createReporter({rules: [{metric: 'value', max: 5}]});

        await reporter.onEnd(buildResult('passed'));

        expect(resolveBudgetRules).not.toHaveBeenCalled();
      });

      it('should resolve under the conditions of the first measured test', async () => {
        const resolveBudgetRules = vi.fn<NonNullable<PresenterWriter['resolveBudgetRules']>>().mockResolvedValue([]);
        Object.assign(presenter, {resolveBudgetRules});
        const reporter = new PlaywrightPerformanceReporter({
          ...options, presenters: [presenter], budgets: {rules: [relativeRule]}, browsers: {chromium: {conditions: {cpuSlowdown: 4}}},
        });
        Object.assign(reporter, {metricsEngine: mockMetricsEngine});
        mockMetricsEngine.getBrowser.mockReturnValue('chromium');
        mockMetricsEngine.getMetric.mockResolvedValue([]);

        await reporter.onTestBegin({...mockTestCase, parent: {project: () => ({use: {defaultBrowserType: 'chromium'}})}}, mockTestResult);
        await reporter.onEnd(buildResult('passed'));

        expect(resolveBudgetRules).toHaveBeenCalledWith(expect.objectContaining({condition: 'CPU 4x slowdown'}));
      });
    });

    it('should close presenters when evaluation fails', async () => {
      const reporter = createReporter({rules: [{metric: 'value', max: 5}]});
      // @ts-expect-error -- a broken sample, which fails the evaluation
      reporter['budgetLedger']['samples'].push(null);
      const result = buildResult('passed');

      await reporter.onEnd(result);

      expect(result.status).toStrictEqual('passed');
      expect(errorSpy).toHaveBeenCalledWith('Error evaluating budgets', expect.any(String));
      expect(presenter.close).toHaveBeenCalled();
    });
  });

  describe('workers', () => {
    const resultOf = (parallelIndex: number): TestResult => ({...mockTestResult, parallelIndex});
    const projectTest = (id: string, args: string[]): ReportedTestCase => ({
      ...mockTestCase,
      id,
      parent: {project: () => ({use: {defaultBrowserType: 'chromium', launchOptions: {args: ['--headless', ...args]}}})},
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('should measure every worker with its own browser connection and port', async () => {
      const reporter = new PlaywrightPerformanceReporter({...options, debuggingPort: {perWorker: true}});
      const firstEngine = new MetricsEngineFixture();
      const secondEngine = new MetricsEngineFixture();
      Object.assign(reporter, {metricsEngine: firstEngine});
      Object.assign(reporter['getWorker'](resultOf(1)), {metricsEngine: secondEngine});
      for (const engine of [firstEngine, secondEngine]) {
        engine.getBrowser.mockReturnValue('chromium');
        engine.getMetric.mockResolvedValue([{metric: {}}]);
      }

      await reporter.onTestBegin(projectTest('first', ['--remote-debugging-port=9300']), resultOf(0));
      await reporter.onTestBegin(projectTest('second', ['--remote-debugging-port=9300']), resultOf(1));

      expect(firstEngine.setupBrowser).toHaveBeenCalledWith('chromium', {defaultBrowserType: 'chromium', launchOptions: {args: ['--headless', '--remote-debugging-port=9300']}}, undefined);
      expect(secondEngine.setupBrowser).toHaveBeenCalledWith('chromium', {defaultBrowserType: 'chromium', launchOptions: {args: ['--headless', '--remote-debugging-port=9301']}}, undefined);
      expect([firstEngine.getMetric.mock.calls.length, secondEngine.getMetric.mock.calls.length]).toStrictEqual([2, 2]);

      // Steps of the second test are measured in the browser of the second worker
      firstEngine.getMetric.mockClear();
      secondEngine.getMetric.mockClear();
      await reporter.onStepBegin(projectTest('second', []), resultOf(1), {...mockTestStep, category: 'test.step'});
      expect(firstEngine.getMetric).not.toHaveBeenCalled();
      expect(reporter['workers'].get(1)?.latestCaseId).toBe('second');
    });

    it('should use the configured base port', () => {
      const reporter = new PlaywrightPerformanceReporter({...options, debuggingPort: {perWorker: true, base: 10_000}});

      expect(reporter['withDebuggingPort']({launchOptions: {args: []}}, resultOf(2))).toStrictEqual({launchOptions: {args: ['--remote-debugging-port=10002']}});
      expect(reporter['withDebuggingPort']({}, resultOf(0))).toStrictEqual({launchOptions: {args: ['--remote-debugging-port=10000']}});
    });

    it('should share the connection of the first worker without perWorker', () => {
      const reporter = new PlaywrightPerformanceReporter(options);
      const details = {launchOptions: {args: ['--remote-debugging-port=9222']}};

      expect(reporter['getWorker'](resultOf(3))).toBe(reporter['getWorker'](resultOf(0)));
      expect(reporter['withDebuggingPort'](details, resultOf(3))).toBe(details);
    });

    it('should stop every sampling interval of a step', async () => {
      vi.useFakeTimers();
      const reporter = new PlaywrightPerformanceReporter({
        ...options,
        browsers: {
          chromium: {
            sampling: {
              metrics: [
                {samplingTimeoutInMilliseconds: 10, metric: new nativeChromiumObservers.usedJsHeapSize()},
                {samplingTimeoutInMilliseconds: 10, metric: new nativeChromiumObservers.totalJsHeapSize()},
              ],
            },
          },
        },
      });
      Object.assign(reporter, {metricsEngine: mockMetricsEngine});
      mockMetricsEngine.getMetric.mockResolvedValue([]);
      const results = reporter['createTestPerformance']('1f', '2f', 'step');

      await reporter['executeSamplingMetrics']({
        results, caseId: '1f', stepId: '2f', hook: 'onTestStep', browser: 'chromium',
      });
      reporter['samplingTimers'].stop({hook: 'onTestStep', caseId: '1f', stepId: '2f'});
      await vi.advanceTimersByTimeAsync(100);

      expect(mockMetricsEngine.getMetric).not.toHaveBeenCalled();
    });
  });

  describe('fixture mode', () => {
    const chunk = (stepId: string, value: number) => ({
      // eslint-disable-next-line @typescript-eslint/naming-convention -- id of the test case
      '1f': {
        [stepId]: {
          name: stepId, startMetrics: [], stopMetrics: [{metric: {largestContentfulPaint: value}}], samplingMetrics: [], startMeasurement: 0, endMeasurement: 0,
        },
      },
    });
    const withAttachment = (body: string | undefined): TestResult => ({
      ...mockTestResult,
      attachments: [{name: 'playwright-performance-reporter', contentType: 'application/json', ...(body === undefined ? {} : {body: Buffer.from(body)})}],
    });

    let presenter: {write: Mock; close: Mock; delete: Mock};
    let reporter: PlaywrightPerformanceReporter;

    beforeEach(() => {
      presenter = {
        write: vi.fn().mockResolvedValue(true),
        close: vi.fn().mockResolvedValue(true),
        delete: vi.fn().mockResolvedValue(true),
      };
      reporter = new PlaywrightPerformanceReporter({
        ...options, mode: 'fixture', presenters: [presenter], budgets: {rules: [{metric: 'largestContentfulPaint', max: 2500}]},
      });
      Object.assign(reporter, {metricsEngine: mockMetricsEngine});
      vi.spyOn(Logger, 'info').mockImplementation(() => {});
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('should not measure in the test runner', async () => {
      const testCase: ReportedTestCase = {...mockTestCase, parent: {project: () => ({use: {defaultBrowserType: 'chromium'}})}};

      await reporter.onTestBegin(testCase, mockTestResult);
      await reporter.onStepBegin(testCase, mockTestResult, mockTestStep);
      await reporter.onStepEnd(testCase, mockTestResult, mockTestStep);

      expect(mockMetricsEngine.setupBrowser).not.toHaveBeenCalled();
      expect(mockMetricsEngine.getMetric).not.toHaveBeenCalled();
      expect(presenter.write).not.toHaveBeenCalled();
    });

    it('should forward the attached chunks in order and evaluate budgets on them', async () => {
      const chunks = [chunk('a', 1000), chunk('b', 3000)];

      await reporter.onTestEnd(mockTestCase, withAttachment(JSON.stringify(chunks)));
      const {status} = await reporter.onEnd({status: 'passed', startTime: new Date(0), duration: 0}) as {status: string};

      expect(presenter.write.mock.calls).toStrictEqual([[chunks[0]], [chunks[1]]]);
      expect(status).toBe('failed');
      expect(mockMetricsEngine.destroy).not.toHaveBeenCalled();
    });

    it('should group the budget samples of the attached chunks by the test name', async () => {
      await reporter.onTestEnd(mockTestCase, withAttachment(JSON.stringify([chunk('a', 1000)])));

      expect(reporter['budgetLedger']['samples']).toStrictEqual([{name: 'a', testName: 'title > path', metric: {largestContentfulPaint: 1000}}]);
    });

    const render = (stepId: string, ...stopMetrics: Array<Record<string, number>>) => ({
      // eslint-disable-next-line @typescript-eslint/naming-convention -- id of the test case
      '1f': {
        [stepId]: {
          name: 'Render', startMetrics: [], stopMetrics: stopMetrics.map(metric => ({metric})), samplingMetrics: [], startMeasurement: 0, endMeasurement: 0, endMeasurementOffset: 1,
        },
      },
    });

    it.each([
      ['a never-measured metric', [render('render-1', {other: 1})], 'unchecked: metric "value" of tests matching "*": the matching tests and steps never measured it'],
      [
        'one of several executions without the metric',
        [render('render-1', {value: 1}, {other: 2}), render('render-2', {other: 3})],
        'partly unchecked: metric "value" of tests matching "*": 1 of 2 execution(s) without a value (tests: "title > path > Render")',
      ],
      [
        'one of several executions that share a step id without the metric',
        [render('render-1', {value: 1}), render('render-1', {other: 3})],
        'partly unchecked: metric "value" of tests matching "*": 1 of 2 execution(s) without a value (tests: "title > path > Render")',
      ],
      [
        'an execution with empty stopMetrics',
        [render('render-1', {value: 1}), render('render-2')],
        'partly unchecked: metric "value" of tests matching "*": 1 of 2 execution(s) without a value (tests: "title > path > Render")',
      ],
    ])('should annotate %s and keep the run passing', async (_, chunks, message) => {
      vi.stubEnv('GITHUB_ACTIONS', 'true');
      vi.spyOn(Logger, 'warning').mockImplementation(() => {});
      const rawSpy = vi.spyOn(Logger, 'raw').mockImplementation(() => {});
      const uncheckedReporter = new PlaywrightPerformanceReporter({
        ...options, mode: 'fixture', presenters: [presenter], budgets: {rules: [{metric: 'value', max: 100}]},
      });

      await uncheckedReporter.onTestEnd(mockTestCase, withAttachment(JSON.stringify(chunks)));
      const {status} = await uncheckedReporter.onEnd({status: 'passed', startTime: new Date(0), duration: 0});

      expect({status, chunksWritten: presenter.write.mock.calls.length, annotations: rawSpy.mock.calls.flat()}).toStrictEqual({
        status: 'passed',
        chunksWritten: chunks.length,
        annotations: [`::notice title=Budget not checked::Budget rule ${message}`],
      });
    });

    it.each<[string, FullConfig['shard'], number[], {status: FullResult['status']; level: string}]>([
      ['fail an unsharded run', null, [1], {status: 'failed', level: 'error'}],
      ['pass the only shard of a run', {current: 1, total: 1}, [1], {status: 'passed', level: 'notice'}],
      ['pass a shard of a run', {current: 2, total: 3}, [1], {status: 'passed', level: 'notice'}],
      ['pass a run in which no test ended', null, [], {status: 'passed', level: 'notice'}],
    ])('should %s on an unchecked rule with onUnchecked fail', async (_, shard, valuesOfTests, expected) => {
      vi.stubEnv('GITHUB_ACTIONS', 'true');
      vi.spyOn(Logger, 'error').mockImplementation(() => {});
      vi.spyOn(Logger, 'warning').mockImplementation(() => {});
      const rawSpy = vi.spyOn(Logger, 'raw').mockImplementation(() => {});
      const failingReporter = new PlaywrightPerformanceReporter({
        ...options, mode: 'fixture', presenters: [presenter], budgets: {rules: [{metric: 'value', max: 100, namePattern: 'renamed'}], onUnchecked: 'fail'},
      });

      failingReporter.onBegin(new FullConfigFixture(shard).config, mockSuite);
      await Promise.all(valuesOfTests.map(async value => failingReporter.onTestEnd(mockTestCase, withAttachment(JSON.stringify([chunk('a', value)])))));
      const {status} = await failingReporter.onEnd({status: 'passed', startTime: new Date(0), duration: 0});

      expect({status, annotations: rawSpy.mock.calls.flat()}).toStrictEqual({
        status: expected.status,
        annotations: [`::${expected.level} title=Budget not checked::Budget rule unchecked: metric "value" of tests matching "renamed": no measured test or step matched the pattern`],
      });
    });

    it.each(['timedout', 'interrupted', 'failed'] as const)('should keep the status %s on an unchecked rule with onUnchecked fail', async runStatus => {
      vi.spyOn(Logger, 'error').mockImplementation(() => {});
      const failingReporter = new PlaywrightPerformanceReporter({
        ...options, mode: 'fixture', presenters: [presenter], budgets: {rules: [{metric: 'missing', max: 100}], onUnchecked: 'fail'},
      });

      await failingReporter.onTestEnd(mockTestCase, withAttachment(JSON.stringify([chunk('a', 1)])));

      await expect(failingReporter.onEnd({status: runStatus, startTime: new Date(0), duration: 0})).resolves.toStrictEqual({status: runStatus});
    });

    it('should ignore tests without measurements and log invalid ones', async () => {
      const errorSpy = vi.spyOn(Logger, 'error').mockImplementation(() => {});

      await reporter.onTestEnd(mockTestCase, mockTestResult);
      await reporter.onTestEnd(mockTestCase, withAttachment(undefined));
      await reporter.onTestEnd(mockTestCase, withAttachment('{not json'));
      await reporter.onTestEnd(mockTestCase, withAttachment('{"a": 1}'));

      expect(presenter.write).not.toHaveBeenCalled();
      expect(errorSpy).toHaveBeenCalledTimes(2);
    });

    it('should finish running hooks before closing the presenters', async () => {
      let releaseWrite = () => {};
      presenter.write.mockImplementationOnce(async () => new Promise(resolve => {
        releaseWrite = () => {
          resolve(true);
        };
      }));

      // Playwright doesn't await onTestEnd, e.g. when merging reports
      void reporter.onTestEnd(mockTestCase, withAttachment(JSON.stringify([chunk('a', 1000)])));
      const end = reporter.onEnd({status: 'passed', startTime: new Date(0), duration: 0});
      await new Promise(setImmediate);
      expect(presenter.close).not.toHaveBeenCalled();

      releaseWrite();
      await end;
      expect(presenter.close).toHaveBeenCalled();
    });
  });

  describe('conditions', () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    const createReporter = (browsers: Options['browsers']) => {
      const reporter = new PlaywrightPerformanceReporter({...options, browsers});
      Object.assign(reporter, {metricsEngine: mockMetricsEngine});
      return reporter;
    };

    it('should throw on invalid conditions', () => {
      expect(() => createReporter({chromium: {conditions: {cpuSlowdown: 0}}})).toThrow('Invalid conditions');
    });

    it('should ignore conditions for other browsers than chromium', () => {
      const warningSpy = vi.spyOn(Logger, 'warning').mockImplementation(() => {});
      const reporter = createReporter({webkit: {conditions: {cpuSlowdown: 4}}});

      expect(reporter['conditions']).toStrictEqual({});
      expect(warningSpy).toHaveBeenCalledWith('Conditions are only supported for chromium and are ignored for webkit');
    });

    it('should pass the conditions to the browser and record them on the test', async () => {
      const reporter = createReporter({chromium: {conditions: {cpuSlowdown: 4}}});
      const testCase: ReportedTestCase = {...mockTestCase, parent: {project: () => ({use: {defaultBrowserType: 'chromium'}})}};
      mockMetricsEngine.getBrowser.mockReturnValue('chromium');
      mockMetricsEngine.getMetric.mockResolvedValue([]);

      await reporter.onTestBegin(testCase, mockTestResult);

      const conditions = reporter['conditions'].chromium;
      expect(conditions).toStrictEqual(expect.objectContaining({cpuSlowdown: 4, description: 'CPU 4x slowdown'}));
      expect(mockMetricsEngine.setupBrowser).toHaveBeenCalledWith('chromium', {defaultBrowserType: 'chromium'}, conditions);
      const [chunk] = presenterWrite.mock.calls[0]!;
      expect(chunk['1f']?.['TEST_CASE_PARENT']?.conditions).toBe(conditions);
    });
  });

  describe('step selection', () => {
    it('should throw on invalid steps', () => {
      // @ts-expect-error -- an unknown category, which is rejected at runtime
      expect(() => new PlaywrightPerformanceReporter({...options, steps: {categories: ['unknown']}})).toThrow('Invalid steps');
    });

    it('should warn about categories the fixture mode does not measure', () => {
      const warningSpy = vi.spyOn(Logger, 'warning').mockImplementation(() => {});

      // oxlint-disable-next-line no-new -- the constructor warns, which is what is tested
      new PlaywrightPerformanceReporter({...options, mode: 'fixture', steps: {categories: ['test.step', 'pw:api']}});

      expect(warningSpy).toHaveBeenCalledWith('The fixture mode only measures test.step(), the step categories pw:api are ignored');
      warningSpy.mockRestore();
    });

    it('should measure the selected Playwright API steps', async () => {
      const reporter = new PlaywrightPerformanceReporter({...options, steps: {categories: ['pw:api'], titlePattern: 'Navigate to *'}});
      Object.assign(reporter, {metricsEngine: mockMetricsEngine});
      mockMetricsEngine.getBrowser.mockReturnValue('chromium');
      const executeMetrics = vi.fn();
      Object.assign(reporter, {executeMetrics});
      const navigation: TestStep = {
        ...mockTestStep, category: 'pw:api', title: 'Navigate to "/"', titlePath: () => ['Navigate to "/"'],
      };
      const click: TestStep = {
        ...mockTestStep, category: 'pw:api', title: 'Click button', titlePath: () => ['Click button'],
      };

      await reporter.onStepBegin(mockTestCase, mockTestResult, navigation);
      await reporter.onStepBegin(mockTestCase, mockTestResult, click);
      await reporter.onStepBegin(mockTestCase, mockTestResult, {...mockTestStep, category: 'test.step'});

      expect(executeMetrics).toHaveBeenCalledTimes(2);
      expect(executeMetrics).toHaveBeenCalledWith(expect.objectContaining({caseId: '1f', hook: 'onTestStep', browser: 'chromium'}), 'onStart');
    });
  });

  describe('executions', () => {
    it('should record the execution of a test and group its budget samples by the test name', async () => {
      const reporter = new PlaywrightPerformanceReporter({...options, budgets: {rules: [{metric: 'value', max: 1}]}});
      Object.assign(reporter, {metricsEngine: mockMetricsEngine});
      mockMetricsEngine.getBrowser.mockReturnValue('chromium');
      mockMetricsEngine.getMetric.mockResolvedValue([{metric: {value: 2}}]);

      await reporter.onTestBegin({...mockTestCase, repeatEachIndex: 2}, {...mockTestResult, retry: 1});
      await reporter.onTestEnd(mockTestCase, mockTestResult);

      const [chunk] = presenterWrite.mock.calls[0]!;
      expect(chunk['1f']?.['TEST_CASE_PARENT']?.execution).toStrictEqual({repeatEachIndex: 2, retry: 1});
      expect(reporter['budgetLedger']['samples']).toContainEqual({name: 'title > path', testName: 'title > path', metric: {value: 2}});
    });
  });

  describe('metadata and budget violations', () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('should write the metadata to the test', async () => {
      const reporter = new PlaywrightPerformanceReporter({...options, metadata: {release: '1.2.3'}});
      Object.assign(reporter, {metricsEngine: mockMetricsEngine});
      mockMetricsEngine.getBrowser.mockReturnValue('chromium');
      mockMetricsEngine.getMetric.mockResolvedValue([]);

      await reporter.onTestBegin(mockTestCase, mockTestResult);

      const [chunk] = presenterWrite.mock.calls[0]!;
      expect(chunk['1f']?.['TEST_CASE_PARENT']?.metadata).toStrictEqual(expect.objectContaining({release: '1.2.3', node: process.version}));
    });

    it.each([
      ['the shard of a sharded run', {current: 2, total: 3}, {shardCurrent: '2', shardTotal: '3'}],
      ['no shard of an unsharded run', null, {shardCurrent: undefined, shardTotal: undefined}],
    ])('should write %s into the metadata of the test', async (_, shard, expected) => {
      const reporter = new PlaywrightPerformanceReporter({...options, metadata: {release: '1.2.3'}});
      Object.assign(reporter, {metricsEngine: mockMetricsEngine});
      mockMetricsEngine.getBrowser.mockReturnValue('chromium');
      mockMetricsEngine.getMetric.mockResolvedValue([]);

      reporter.onBegin(new FullConfigFixture(shard).config, mockSuite);
      await reporter.onTestBegin(mockTestCase, mockTestResult);

      const [chunk] = presenterWrite.mock.calls[0]!;
      const metadata = chunk['1f']?.['TEST_CASE_PARENT']?.metadata;
      expect({shardCurrent: metadata?.['shardCurrent'], shardTotal: metadata?.['shardTotal']}).toStrictEqual(expected);
    });

    it('should pass the budget violations to the presenters before closing them', async () => {
      vi.spyOn(Logger, 'error').mockImplementation(() => {});
      vi.spyOn(Logger, 'info').mockImplementation(() => {});
      const calls: string[] = [];
      const presenter = {
        write: vi.fn().mockResolvedValue(true),
        close: vi.fn(async () => {
          calls.push('close');
          return true;
        }),
        delete: vi.fn().mockResolvedValue(true),
        onBudgetViolations: vi.fn(async () => {
          calls.push('violations');
        }),
      } satisfies PresenterWriter;
      const withoutHook: PresenterWriter = {write: vi.fn(), close: vi.fn().mockResolvedValue(true), delete: vi.fn()};
      const reporter = new PlaywrightPerformanceReporter({
        ...options, presenters: [presenter, withoutHook], budgets: {rules: [{metric: 'value', max: 1}]},
      });
      recordValue(reporter, 'step', 2);

      await reporter.onEnd({status: 'passed', startTime: new Date(0), duration: 0});

      expect(presenter.onBudgetViolations).toHaveBeenCalledWith([expect.objectContaining({metric: 'value', actual: 2, limit: 1})]);
      expect(calls).toStrictEqual(['violations', 'close']);
    });

    it('should not pass violations without budgets', async () => {
      vi.spyOn(Logger, 'info').mockImplementation(() => {});
      const onBudgetViolations = vi.fn();
      const reporter = new PlaywrightPerformanceReporter({
        ...options, presenters: [{
          write: vi.fn(), close: vi.fn().mockResolvedValue(true), delete: vi.fn(), onBudgetViolations,
        }],
      });

      await reporter.onEnd({status: 'passed', startTime: new Date(0), duration: 0});

      expect(onBudgetViolations).not.toHaveBeenCalled();
    });
  });

  describe('performance score', () => {
    const page = (metric: Record<string, number>) => ({
      id: 'page-1', type: 'page', url: 'https://example.com', metric,
    });
    const stopOf = async (reporter: PlaywrightPerformanceReporter, metrics: unknown[][]) => {
      for (const resolved of metrics) {
        mockMetricsEngine.getMetric.mockResolvedValueOnce(resolved);
      }

      const results = reporter['createTestPerformance']('1f', 'step', 'step');
      const observer: ChromiumMetricObserver = {
        name: 'observer', plugins: [], async onStart() {}, async onSampling() {}, async onStop() {},
      };
      Object.assign(reporter, {options: {...reporter['options'], browsers: {chromium: {onTestStep: {metrics: metrics.map(() => observer)}}}}});
      await reporter['executeMetrics']({
        results, caseId: '1f', stepId: 'step', hook: 'onTestStep', browser: 'chromium',
      }, 'onStop');
      return results['1f']!['step']!.stopMetrics as Array<{id?: string; type?: string; metric: Record<string, unknown>}>;
    };

    it('should score every page from the metrics of all observers', async () => {
      const reporter = new PlaywrightPerformanceReporter({...options, scoring: {device: 'mobile'}});
      Object.assign(reporter, {metricsEngine: mockMetricsEngine});

      const stopMetrics = await stopOf(reporter, [
        [page({largestContentfulPaint: 4000, firstContentfulPaint: 3000, cumulativeLayoutShift: 0.25}), {id: 'worker', type: 'worker', metric: {largestContentfulPaint: 1}}],
        [page({totalBlockingTime: 600})],
      ]);

      expect(stopMetrics.at(-1)).toStrictEqual({
        id: 'page-1', type: 'page', url: 'https://example.com', metric: {performanceScore: 50, performanceScoreMissing: 'speedIndex'},
      });
      expect(stopMetrics.filter(entry => 'performanceScore' in entry.metric)).toHaveLength(1);
    });

    it('should not score without enough inputs or when disabled', async () => {
      const reporter = new PlaywrightPerformanceReporter(options);
      Object.assign(reporter, {metricsEngine: mockMetricsEngine});
      const withoutInputs = await stopOf(reporter, [[page({largestContentfulPaint: 1000})]]);
      expect(withoutInputs.some(entry => 'performanceScore' in entry.metric)).toBe(false);

      const disabled = new PlaywrightPerformanceReporter({...options, scoring: false});
      Object.assign(disabled, {metricsEngine: mockMetricsEngine});
      const withoutScoring = await stopOf(disabled, [[page({largestContentfulPaint: 1000, totalBlockingTime: 0})]]);
      expect(withoutScoring.some(entry => 'performanceScore' in entry.metric)).toBe(false);
    });
  });

  describe('snapshots', () => {
    it('should keep snapshots disabled by default', () => {
      const reporter = new PlaywrightPerformanceReporter(options);
      expect(reporter['snapshotOptions']).toStrictEqual({enabled: false, maxBytes: 65_536});
    });

    it('should merge partial snapshot options per key over the defaults', () => {
      const enabled = new PlaywrightPerformanceReporter({...options, snapshots: {enabled: true}});
      const limited = new PlaywrightPerformanceReporter({...options, snapshots: {maxBytes: 1024}});
      expect({enabled: enabled['snapshotOptions'], limited: limited['snapshotOptions']}).toStrictEqual({
        enabled: {enabled: true, maxBytes: 65_536},
        limited: {enabled: false, maxBytes: 1024},
      });
    });
  });
});
