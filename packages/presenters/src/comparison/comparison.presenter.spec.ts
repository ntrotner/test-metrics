/* eslint-disable @typescript-eslint/naming-convention -- the test data uses the CDP metric names and the result keys of the reporter */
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
  vi,
} from 'vitest';
import {
  Logger,
  median,
  percentile,
  metricUnit,
  type ResultAccumulator,
  type TargetMetric,
  type TestPerformance,
} from '@test-metrics/core';
import {
  nativePresenters,
} from '..';
import {
  buildStepComparisons,
  compareRuns,
  scaledMedianAbsoluteDeviation,
  splitRuns,
} from '../helpers/performance/compare-runs';
import {
  mergeRepeats,
} from '../helpers/performance/merge-repeats';
import {
  summarizeEntities,
  summarizeRun,
} from '../helpers/performance/summarize-run';
import {
  toRunRecord,
} from '../helpers/performance/run-record';
import {
  loadHistory,
  readStagedRun,
} from '../helpers/platform/run-history';
import {
  classifyMetric,
} from '../helpers/performance/classify-metric';
import {
  HistoryStoreFixture,
} from '../helpers/platform/history-store/history-store.fixture';
import {
  type MetricComparison,
  type RunSummary,
} from './comparison.interfaces';

type RunInput = {
  start: number;
  taskDuration: number;
  heapSamples: number[];
  networkRequests: number;
  cpuActiveTime: number;
};

const performance = (name: string, fields: Partial<Record<string, unknown>>) => ({
  name,
  startMetrics: [],
  stopMetrics: [],
  samplingMetrics: [],
  startMeasurement: 0,
  endMeasurement: 0,
  ...fields,
});

const target = (metric: TargetMetric['metric']): TargetMetric => ({id: 'page', metric});

/**
 * Chunks as written by the reporter for one test with one step
 */
function buildRun(input: RunInput): ResultAccumulator[] {
  const stepStart = input.start + 10;
  const stepEnd = stepStart + 1000;
  const sampleInterval = 1000 / (input.heapSamples.length + 1);
  // Network counters grow linearly within the step
  const network = (time: number) => {
    const requests = input.networkRequests * Math.min(1, Math.max(0, time - stepStart) / 1000);
    return {totalNetworkRequests: requests, totalNetworkTransferSize: requests * 100, totalNetworkDuration: requests * 5};
  };

  const startMetric = target({
    JSHeapUsedSize: input.heapSamples[0]!, TaskDuration: 1, ScriptDuration: 0.5, Timestamp: input.start, ...network(stepStart),
  });
  const stopMetric = target({
    JSHeapUsedSize: input.heapSamples.at(-1)!, TaskDuration: 1 + input.taskDuration, ScriptDuration: 0.5 + (input.taskDuration / 2), Timestamp: stepEnd, ...network(stepEnd),
  });
  const profile = target({
    cpuProfileDuration: 1000,
    cpuProfileSampleCount: 1000,
    cpuProfileActiveTime: input.cpuActiveTime,
    cpuProfileIdleTime: 1000 - input.cpuActiveTime,
  });

  return [
    {case: {TEST_CASE_PARENT: performance('suite > test', {startMetrics: [startMetric], startMeasurement: input.start, startMeasurementOffset: 1})}},
    {case: {step: performance('open page', {startMetrics: [startMetric, target({})], startMeasurement: stepStart, startMeasurementOffset: 1})}},
    ...input.heapSamples.map((heap, index) => ({
      case: {
        step: performance('open page', {
          startMeasurement: stepStart,
          endMeasurement: stepStart + (sampleInterval * (index + 1)),
          endMeasurementOffset: 1,
          samplingMetrics: [target({JSHeapUsedSize: heap, ...network(stepStart + (sampleInterval * (index + 1)))})],
        }),
      },
    })),
    {
      case: {
        step: performance('open page', {
          stopMetrics: [stopMetric, profile], startMeasurement: stepEnd, endMeasurement: stepEnd, endMeasurementOffset: 1,
        }),
      },
    },
    {case: {second: performance('submit form', {startMetrics: [target({TaskDuration: 5})], startMeasurement: stepEnd + 1, startMeasurementOffset: 1})}},
    {
      case: {
        second: performance('submit form', {
          stopMetrics: [target({TaskDuration: 5.5})], startMeasurement: stepEnd + 3, endMeasurement: stepEnd + 3, endMeasurementOffset: 1,
        }),
      },
    },
    {
      case: {
        TEST_CASE_PARENT: performance('suite > test', {
          stopMetrics: [stopMetric], startMeasurement: stepEnd + 5, endMeasurement: stepEnd + 5, endMeasurementOffset: 1,
        }),
      },
    },
  ] as ResultAccumulator[];
}

const baselineInputs: [RunInput, RunInput, RunInput] = [
  {
    start: 1000, taskDuration: 1, heapSamples: [100, 100, 100], networkRequests: 10, cpuActiveTime: 20,
  },
  {
    start: 2000, taskDuration: 1.05, heapSamples: [102, 102, 102, 102, 102], networkRequests: 10, cpuActiveTime: 21,
  },
  {
    start: 3000, taskDuration: 0.95, heapSamples: [98, 98], networkRequests: 10, cpuActiveTime: 19,
  },
];

/**
 * Chunks of a run as written for a repeat of the test with `repeatEach`
 *
 * @param chunks chunks of a run of the test `case`
 * @param caseId id of the repeat
 * @param repeatEachIndex index of the repeat
 */
function asRepeat(chunks: ResultAccumulator[], caseId: string, repeatEachIndex: number): ResultAccumulator[] {
  return chunks.map(chunk => {
    const steps = structuredClone(chunk['case'])!;
    const test = steps['TEST_CASE_PARENT'];
    if (test !== undefined && test.startMetrics.length > 0) {
      test.execution = {repeatEachIndex, retry: 0};
    }

    return {[caseId]: steps};
  });
}

/**
 * Chunks of a run whose start and stop measurements of the given steps have no network request counter
 *
 * @param chunks chunks of a run of the test `case`
 * @param stepIds steps that lose the counter
 */
function withoutNetworkRequests(chunks: ResultAccumulator[], stepIds: string[]): ResultAccumulator[] {
  return chunks.map(chunk => {
    const copy = structuredClone(chunk);
    for (const stepId of stepIds) {
      for (const metric of [...(copy['case']?.[stepId]?.startMetrics ?? []), ...(copy['case']?.[stepId]?.stopMetrics ?? [])]) {
        delete metric.metric['totalNetworkRequests'];
      }
    }

    return copy;
  });
}

/**
 * Chunks of a run with the step `step` of the test `case` renamed
 *
 * @param chunks chunks of a run of the test `case`
 * @param name new name of the step
 */
function withRenamedStep(chunks: ResultAccumulator[], name: string): ResultAccumulator[] {
  return chunks.map(chunk => {
    const renamed = structuredClone(chunk);
    const step = renamed['case']?.['step'];
    if (step !== undefined) {
      step.name = name;
    }

    return renamed;
  });
}

/**
 * Chunks of a run whose step `step` of the test `case` dispatched the given store actions
 *
 * @param chunks chunks of a run of the test `case`
 * @param sequence dispatched action types, joined
 */
function withStoreActions(chunks: ResultAccumulator[], sequence: string): ResultAccumulator[] {
  return chunks.map(chunk => {
    const copy = structuredClone(chunk);
    for (const stop of copy['case']?.['step']?.stopMetrics ?? []) {
      Object.assign(stop.metric, {'storeActions:sequence': sequence, 'storeActions:payloadDigest': 'digest'});
    }

    return copy;
  });
}

/**
 * Chunks of a run whose every measurement carries snapshots, one of them named like a compared metric
 *
 * @param chunks chunks of a run of the test `case`
 */
function withSnapshots(chunks: ResultAccumulator[]): ResultAccumulator[] {
  return chunks.map(chunk => {
    const copy = structuredClone(chunk);
    for (const step of Object.values(copy['case'] ?? {})) {
      for (const measurement of [...step.startMetrics, ...step.stopMetrics, ...step.samplingMetrics]) {
        measurement.snapshots = {store: {cart: [{sku: 'a-1', quantity: 2}]}, TaskDuration: 'not a number'};
      }
    }

    return copy;
  });
}

/**
 * Latest measurement of the step `step` of the test `case` with stop metrics
 *
 * @param chunks chunks of a run of the test `case`
 */
function latestStopOfStep(chunks: ResultAccumulator[]): TestPerformance {
  const step = chunks.map(chunk => chunk['case']?.['step']).findLast(measured => (measured?.stopMetrics.length ?? 0) > 0);
  if (step === undefined) {
    throw new Error('The step was never stopped');
  }

  return step;
}

/**
 * Chunks of a run whose stop measurements of the step `step` also carry the string values of the app state
 *
 * @param chunks chunks of a run of the test `case`
 * @param beta value of the flag `flags.beta`
 */
function withAppState(chunks: ResultAccumulator[], beta: string): ResultAccumulator[] {
  return chunks.map(chunk => {
    const step = chunk['case']?.['step'];
    if (step === undefined || step.stopMetrics.length === 0) {
      return chunk;
    }

    return {case: {step: {...step, stopMetrics: [...step.stopMetrics, target({'appState:flags.beta': beta, 'appState:items.0.id': '7'})]}}};
  });
}

/**
 * Chunks of a run whose step `step` of the test `case` ends with an eventLog measurement
 *
 * @param chunks chunks of a run of the test `case`
 * @param eventLog signature and file the observer reported
 */
function withEventLog(chunks: ResultAccumulator[], eventLog: {signature: string; file?: string}): ResultAccumulator[] {
  const copy = structuredClone(chunks);
  latestStopOfStep(copy).stopMetrics.push(target({
    eventLogSignature: eventLog.signature, totalEventLogEvents: 2, ...(eventLog.file === undefined ? {} : {eventLogFile: eventLog.file}),
  }));
  return copy;
}

describe('Comparison presenter', () => {
  let historyDir: string;
  let outputDir: string;

  beforeEach(() => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'comparison-presenter-'));
    historyDir = path.join(root, 'history');
    outputDir = path.join(root, 'report');
    fs.mkdirSync(historyDir);
  });

  afterEach(() => {
    fs.rmSync(path.dirname(historyDir), {recursive: true, force: true});
  });

  const writeHistory = (file: string, content: unknown) => {
    fs.writeFileSync(path.join(historyDir, file), typeof content === 'string' ? content : JSON.stringify(content));
  };

  // Compact record of a previous run, as the presenter writes it
  const writeRun = (file: string, chunks: ResultAccumulator[]) => {
    writeHistory(file, toRunRecord(summarizeRun(chunks, {file, bandPercentile: 0.05, fallbackStartedAt: 0})));
  };

  const runPresenter = async (chunks: ResultAccumulator[]) => {
    const presenter = new nativePresenters.comparisonPresenter({historyDir, outputDir});
    for (const chunk of chunks) {
      // eslint-disable-next-line no-await-in-loop -- presenters expect the chunks in order of measurement
      await presenter.write(chunk);
    }

    const closed = await presenter.close();
    const report = await presenter.getReport();
    if (!report) {
      throw new Error('The comparison has no report');
    }

    expect(fs.readFileSync(path.join(outputDir, 'performance-comparison.json'), 'utf8')).toBe(JSON.stringify(report, undefined, 2));
    const html = fs.readFileSync(path.join(outputDir, 'performance-comparison.html'), 'utf8');
    return {
      presenter, closed, report, html,
    };
  };

  describe('statistics', () => {
    it('should compute median and scaled median absolute deviation', () => {
      expect([median([3, 1, 2]), median([4, 1, 2, 3]), scaledMedianAbsoluteDeviation([1, 1, 1])]).toStrictEqual([2, 2.5, 0]);
      expect(scaledMedianAbsoluteDeviation([1, 2, 3])).toBeCloseTo(1.4826);
      expect(percentile([1, 2, 3, 4, 5], 0.05)).toBeCloseTo(1.2);
      expect(percentile([5, 1, 3], 1)).toBe(5);
    });
  });

  describe('direction of metrics', () => {
    const comparison = (metric: string, status: 'increased' | 'decreased'): MetricComparison => ({
      entityKey: 'case', entityName: 'test', metric, kind: classifyMetric(metric), unit: metricUnit(metric), status, recentRuns: 1, baselineRuns: 1, series: [],
    });
    const statusOf = (...comparisons: MetricComparison[]) => buildStepComparisons([{
      key: 'case', kind: 'test', testId: 'case', testName: 'test', order: 0,
    }], comparisons)[0]!.status;

    it('should treat a higher performance score as improvement', () => {
      expect(statusOf(comparison('performanceScore', 'increased'))).toBe('improved');
      expect(statusOf(comparison('performanceScore', 'decreased'))).toBe('regressed');
      expect(statusOf(comparison('performanceScore', 'increased'), comparison('TaskDuration', 'decreased'))).toBe('improved');
      expect(statusOf(comparison('performanceScore', 'decreased'), comparison('TaskDuration', 'decreased'))).toBe('mixed');
      expect({kind: classifyMetric('performanceScore'), unit: metricUnit('performanceScore')}).toStrictEqual({kind: 'total', unit: 'score'});
    });
  });

  describe('metric semantics', () => {
    it.each([
      ['entityDuration', 'cumulative', 'ms'],
      ['TaskDuration', 'cumulative', 's'],
      ['ThreadTime', 'cumulative', 's'],
      ['LayoutCount', 'cumulative', 'count'],
      ['JSHeapUsedSize', 'gauge', 'bytes'],
      ['usedJsHeapSize', 'gauge', 'bytes'],
      ['Nodes', 'gauge', 'count'],
      ['totalNetworkRequests', 'cumulative', 'count'],
      ['totalNetworkTransferSize', 'cumulative', 'bytes'],
      ['totalNetworkDuration', 'cumulative', 'ms'],
      ['cpuProfileActiveTime', 'total', 'ms'],
      ['cpuProfileDuration', 'total', 'ms'],
      ['cpuProfileSampleCount', 'total', 'count'],
      ['largestContentfulPaint', 'total', 'ms'],
      ['interactionToNextPaint', 'total', 'ms'],
      ['cumulativeLayoutShift', 'total', 'score'],
      ['lcpRenderDelay', 'total', 'ms'],
      ['lcpSize', 'total', 'count'],
      ['clsLargestShiftValue', 'total', 'score'],
      ['inpInputDelay', 'total', 'ms'],
      ['inpProcessingDuration', 'total', 'ms'],
      ['inpPresentationDelay', 'total', 'ms'],
    ])('should classify %s as %s in %s', (metric, kind, unit) => {
      expect(classifyMetric(metric)).toBe(kind);
      expect(metricUnit(metric)).toBe(unit);
    });
  });

  describe('compareRuns', () => {
    const run = (id: string, value: number): RunSummary => ({
      id,
      file: `${id}.json`,
      startedAt: 0,
      entities: {
        case: {
          key: 'case',
          kind: 'test',
          testId: 'case',
          testName: 'test',
          order: 0,
          duration: 1,
          metrics: {
            TaskDuration: {
              kind: 'cumulative', value, lower: value, upper: value, median: value, observations: 1,
            },
          },
        },
      },
    });
    const compare = (baseline: number[], current: number) => compareRuns(
      [run('current', current)],
      baseline.map((value, index) => run(`run-${index}`, value)),
      {minBaselineRuns: 3, relativeThreshold: 0.1, zScoreThreshold: 2},
    ).find(comparison => comparison.metric === 'TaskDuration')!;

    it('should report changes above the relative threshold and outside the noise', () => {
      expect(compare([1, 1.01, 0.99], 2)).toStrictEqual(expect.objectContaining({
        status: 'increased', baselineMedian: 1, absoluteChange: 1, relativeChange: 1,
      }));
      expect(compare([1, 1.01, 0.99], 0.5).status).toBe('decreased');
      expect(compare([1, 1.01, 0.99], 1).status).toBe('unchanged');
    });

    it('should ignore changes below the relative threshold', () => {
      expect(compare([1, 1.01, 0.99], 1.05).status).toBe('unchanged');
    });

    it('should classify changes within the noise of the baseline as noisy', () => {
      // Spread of the baseline is about 0.74, so a change of 30% has a z-score of about 0.4
      const comparison = compare([1, 1.5, 0.5], 1.3);

      expect(comparison.status).toBe('noisy');
      expect(comparison.relativeChange).toBeCloseTo(0.3);
      expect(comparison.zScore).toBeLessThan(2);
    });

    it('should only use the relative threshold without enough baseline runs', () => {
      expect(compare([0.5, 1.5], 1.3).status).toBe('increased');
    });

    it('should only compare the configured metrics and the duration', () => {
      const runWithHeap = (id: string) => {
        const summary = run(id, 1);
        summary.entities['case']!.metrics['JSHeapUsedSize'] = {
          kind: 'gauge', value: 1, lower: 1, upper: 1, median: 1, observations: 1,
        };
        summary.entities['case']!.metrics['entityDuration'] = {
          kind: 'cumulative', value: 1, lower: 1, upper: 1, median: 1, observations: 1,
        };
        return summary;
      };

      const comparisons = compareRuns([runWithHeap('current')], [runWithHeap('run-0')], {
        minBaselineRuns: 3, relativeThreshold: 0.1, zScoreThreshold: 2, comparedMetrics: ['JSHeapUsedSize'],
      });

      expect(comparisons.map(comparison => comparison.metric)).toStrictEqual(['JSHeapUsedSize', 'entityDuration']);
    });

    it('should not divide by a zero baseline', () => {
      expect(compare([0, 0, 0], 1)).toStrictEqual(expect.objectContaining({status: 'increased', relativeChange: undefined, zScore: undefined}));
    });
  });

  describe('splitRuns', () => {
    const runs = (count: number) => Array.from({length: count}, (_, index) => ({
      id: `run-${index}`, file: '', startedAt: index, entities: {},
    }));
    const ids = (split: ReturnType<typeof splitRuns>) => ({recent: split.recent.map(run => run.id), baseline: split.baseline.map(run => run.id)});
    const settings = {recentRuns: 3, baselineWindow: 4, minBaselineRuns: 3};

    it('should compare the latest runs against the runs before them', () => {
      expect(ids(splitRuns(runs(9), {...runs(10)[9]!}, settings))).toStrictEqual({
        recent: ['run-7', 'run-8', 'run-9'],
        baseline: ['run-3', 'run-4', 'run-5', 'run-6'],
      });
    });

    it('should shrink the recent runs first while the history is short', () => {
      expect(ids(splitRuns(runs(4), runs(5)[4]!, settings))).toStrictEqual({recent: ['run-3', 'run-4'], baseline: ['run-0', 'run-1', 'run-2']});
      expect(ids(splitRuns(runs(2), runs(3)[2]!, settings))).toStrictEqual({recent: ['run-2'], baseline: ['run-0', 'run-1']});
      expect(ids(splitRuns([], runs(1)[0]!, settings))).toStrictEqual({recent: ['run-0'], baseline: []});
    });
  });

  describe('summarizeEntities', () => {
    it('should condense metrics independent of the amount of samples', () => {
      const few = summarizeEntities(buildRun({
        start: 0, taskDuration: 1, heapSamples: [100, 100], networkRequests: 10, cpuActiveTime: 20,
      }), 0.05);
      const many = summarizeEntities(buildRun({
        start: 0, taskDuration: 1, heapSamples: Array.from({length: 30}, () => 100), networkRequests: 10, cpuActiveTime: 20,
      }), 0.05);
      const stepKey = 'case|open page|0';

      expect(Object.entries(few).map(([key, entity]) => [key, entity.order])).toStrictEqual([['case', 0], [stepKey, 1], ['case|submit form|0', 2]]);
      for (const metric of ['JSHeapUsedSize', 'TaskDuration', 'totalNetworkRequests', 'entityDuration', 'cpuProfileActiveTime']) {
        expect(many[stepKey]?.metrics[metric]?.value).toBeCloseTo(few[stepKey]!.metrics[metric]!.value);
      }

      // Band of a counter is its growth, not the absolute counter values
      expect(few[stepKey]?.metrics['TaskDuration']).toStrictEqual(expect.objectContaining({
        kind: 'cumulative', value: 1, rate: 1, lower: 1, median: 1, upper: 1,
      }));
      // Totals only belong to the step that measured them
      expect(few[stepKey]?.metrics['cpuProfileActiveTime']).toStrictEqual(expect.objectContaining({kind: 'total', value: 20}));
      expect({
        heapKind: few[stepKey]?.metrics['JSHeapUsedSize']?.kind,
        submitFormTotal: few['case|submit form|0']?.metrics['cpuProfileActiveTime'],
        timestamp: few[stepKey]?.metrics['Timestamp'],
        stepName: few[stepKey]?.stepName,
        testName: few[stepKey]?.testName,
      }).toStrictEqual({
        heapKind: 'gauge', submitFormTotal: undefined, timestamp: undefined, stepName: 'open page', testName: 'suite > test',
      });
    });

    it('should weight gauges by time instead of by the amount of samples', () => {
      const sample = (time: number, heap: number): ResultAccumulator => ({
        case: {step: performance('open page', {endMeasurement: time, endMeasurementOffset: 1, samplingMetrics: [target({JSHeapUsedSize: heap})]})},
      });
      const withSamples = (samples: ResultAccumulator[]) => {
        const run = buildRun({
          start: 0, taskDuration: 1, heapSamples: [100, 200], networkRequests: 10, cpuActiveTime: 20,
        });
        // Keep start and stop chunks, replace the evenly spaced samples
        return summarizeEntities([...run.slice(0, 2), ...samples, ...run.slice(-4)], 0.05)['case|open page|0']!.metrics['JSHeapUsedSize'];
      };

      const sparse = withSamples([sample(250, 100), sample(750, 200)]);
      const dense = withSamples([sample(250, 100), ...Array.from({length: 20}, (_, index) => sample(750 + (index * 12), 200))]);

      expect(sparse?.value).toBeCloseTo(151);
      expect(dense?.value).toBeCloseTo(sparse!.value);
      expect(dense?.observations).toBeGreaterThan(sparse!.observations);
      expect(sparse).toStrictEqual(expect.objectContaining({lower: 100, upper: 200}));
      expect([dense?.lower, dense?.median, dense?.upper]).toStrictEqual([sparse!.lower, sparse!.median, sparse!.upper]);
    });

    it('should condense a step without duration', () => {
      const run = buildRun({
        start: 0, taskDuration: 1, heapSamples: [100, 200], networkRequests: 10, cpuActiveTime: 20,
      });
      run.at(-2)!['case']!['second']!.endMeasurement = run.at(-3)!['case']!['second']!.startMeasurement;
      const {metrics} = summarizeEntities(run, 0.05)['case|submit form|0']!;

      expect(metrics['entityDuration']?.value).toBe(0);
      expect(metrics['JSHeapUsedSize']).toStrictEqual(expect.objectContaining({
        value: 200, lower: 200, median: 200, upper: 200,
      }));
      expect(metrics['TaskDuration']?.rate).toBeUndefined();
    });

    it('should estimate the boundaries of a step from surrounding samples', () => {
      const run = buildRun({
        start: 0, taskDuration: 1, heapSamples: [100, 100], networkRequests: 10, cpuActiveTime: 20,
      });
      const withoutNetwork = (stepIds: string[]) => summarizeEntities(withoutNetworkRequests(run, stepIds), 0.05)['case|open page|0']!.metrics['totalNetworkRequests']!.value;

      // Step boundaries are interpolated between the test boundaries and the samples
      expect(withoutNetwork(['step'])).toBeGreaterThan(9.5);
      expect(withoutNetwork(['step'])).toBeLessThanOrEqual(10);
      // Without surrounding observations only the growth between the samples is known, nothing is extrapolated
      expect(withoutNetwork(['step', 'TEST_CASE_PARENT'])).toBeCloseTo(3.33, 1);
    });

    it('should tolerate counter resets', () => {
      const run = buildRun({
        start: 0, taskDuration: 1, heapSamples: [100, 100], networkRequests: 10, cpuActiveTime: 20,
      });
      run.splice(-4, 0, {case: {step: performance('open page', {endMeasurement: 900, endMeasurementOffset: 1, samplingMetrics: [target({TaskDuration: 0.25})]})}} as ResultAccumulator);
      const entities = summarizeEntities(run, 0.05);

      // 1 -> reset to 0.25 -> 2
      expect(entities['case|open page|0']?.metrics['TaskDuration']?.value).toBeCloseTo(2);
    });
  });

  describe('loadHistory', () => {
    it('should only include compact records of the supported version', async () => {
      writeRun('b-valid.json', buildRun(baselineInputs[1]));
      writeRun('a-valid.json', buildRun(baselineInputs[0]));
      const legacy = JSON.stringify(buildRun(baselineInputs[2]));
      writeHistory('legacy.json', legacy);
      writeHistory('truncated.json', '{"version":');
      writeHistory('v1.json', {...toRunRecord(summarizeRun(buildRun(baselineInputs[0]), {file: 'v1.json', bandPercentile: 0.05, fallbackStartedAt: 0})), version: 1});
      writeHistory('object.json', {version: 2, not: 'a run'});
      writeHistory('ignored.json', {version: 2, not: 'a run'});
      writeHistory('notes.txt', 'ignored');

      const history = await loadHistory(historyDir, [path.join(historyDir, 'ignored.json')]);

      expect(history.runs.map(run => run.id)).toStrictEqual(['a-valid', 'b-valid']);
      expect(history.runs[0]).not.toHaveProperty('version');
      expect(history.excluded).toStrictEqual([
        {file: 'legacy.json', reason: 'Not a compact run record, e.g. raw history of an earlier version'},
        {file: 'object.json', reason: 'Not a compact run record, e.g. raw history of an earlier version'},
        expect.objectContaining({file: 'truncated.json'}),
        {file: 'v1.json', reason: 'Unsupported run record version 1'},
      ]);
      // Legacy history is neither converted nor deleted
      expect(fs.readFileSync(path.join(historyDir, 'legacy.json'), 'utf8')).toBe(legacy);
    });

    it('should return an empty history for a missing directory', async () => {
      expect(await loadHistory(path.join(historyDir, 'unknown'), [])).toStrictEqual({runs: [], excluded: [], members: new Map()});
    });
  });

  describe('readStagedRun', () => {
    it('should date a run without measurements by its file', async () => {
      writeHistory('empty.json', []);
      const {mtimeMs} = fs.statSync(path.join(historyDir, 'empty.json'));

      expect(await readStagedRun(path.join(historyDir, 'empty.json'), 'run.json', 0.05)).toMatchObject({run: {id: 'run', startedAt: mtimeMs, entities: {}}});
    });

    it('should reject anything but a list of json chunks', async () => {
      writeHistory('mixed.json', [{case: {}}, 1]);
      writeHistory('truncated.json', '[{"case":');

      expect(await readStagedRun(path.join(historyDir, 'mixed.json'), 'run.json', 0.05)).toStrictEqual({excluded: {file: 'run.json', reason: 'Not a list of json chunks'}});
      expect(await readStagedRun(path.join(historyDir, 'truncated.json'), 'run.json', 0.05)).toMatchObject({excluded: {file: 'run.json'}});
    });

    it('should keep the final values of every target and repeat for budgets', () => {
      const repeat = (caseId: string, repeatEachIndex: number, cpuActiveTime: number) => asRepeat(buildRun({...baselineInputs[0], cpuActiveTime}), caseId, repeatEachIndex);
      const {entities} = summarizeRun([...repeat('case', 0, 20), ...repeat('case-repeat-1', 1, 30)], {file: 'run.json', bandPercentile: 0.05, fallbackStartedAt: 0});

      expect(entities['case|open page|0']?.finalMetrics?.['cpuProfileActiveTime']).toStrictEqual([20, 30]);
      expect(entities['case|open page|0']?.finalMetrics?.['TaskDuration']).toStrictEqual([2, 2]);
      expect(entities['case|submit form|0']?.finalMetrics).toStrictEqual({TaskDuration: [5.5, 5.5]});
    });
  });

  describe('ComparisonPresenter', () => {
    it('should compare the steps against the baseline in order of execution', async () => {
      for (const [index, input] of baselineInputs.entries()) {
        writeRun(`run-${index}.json`, buildRun(input));
      }

      writeRun('incomplete.json', [{case: {}}]);

      const {closed, report, html} = await runPresenter(buildRun({
        start: 10_000, taskDuration: 2, heapSamples: Array.from({length: 12}, () => 100), networkRequests: 5, cpuActiveTime: 60,
      }));

      expect({
        closed,
        status: report.status,
        baselineRuns: report.baselineRuns.length,
        steps: report.steps.map(step => [step.name, step.order]),
        comparedTwoSteps: report.message.includes('Compared 2 step(s)'),
      }).toStrictEqual({
        closed: true,
        status: 'ok',
        baselineRuns: 3,
        steps: [
          ['suite > test', 0],
          ['suite > test > open page', 1],
          ['suite > test > submit form', 2],
        ],
        comparedTwoSteps: true,
      });

      const openPage = report.steps[1];
      const change = (metric: string) => openPage!.changes.find(c => c.metric === metric);

      for (const [index, expected] of [1, 1.05, 0.95, 2].entries()) {
        expect(change('TaskDuration')?.series[index]?.value).toBeCloseTo(expected);
      }

      expect({
        excludedRuns: report.excludedRuns, taskDuration: change('TaskDuration'), cpu: change('cpuProfileActiveTime'), network: change('totalNetworkRequests'), submitForm: report.steps[2],
      }).toMatchObject({
        excludedRuns: [{file: 'incomplete.json', reason: 'Missing required metrics'}],
        taskDuration: {
          status: 'increased', unit: 's', current: 2, baselineMedian: 1,
        },
        cpu: {status: 'increased', kind: 'total', unit: 'ms'},
        network: {status: 'decreased'},
        submitForm: {status: 'unchanged', changes: []},
      });
      expect({status: openPage?.status, heap: change('JSHeapUsedSize'), firstChange: openPage?.changes[0]?.status}).toStrictEqual({
        status: 'mixed',
        // Same heap level with more samples is not a change
        heap: undefined,
        firstChange: 'increased',
      });

      expect({
        title: html.includes('<title>Step Performance Comparison</title>'),
        currentRunId: html.includes('"currentRunId"'),
        stagedRuns: fs.readdirSync(historyDir).filter(file => file.startsWith('performance-run-')).length,
      }).toStrictEqual({title: true, currentRunId: true, stagedRuns: 1});
    });

    it('should compare the median of the recent runs to smooth out a single outlier', async () => {
      const inputs = [...baselineInputs, {...baselineInputs[0], start: 4000}, {...baselineInputs[1], start: 5000}];
      for (const [index, input] of inputs.entries()) {
        writeRun(`run-${index}.json`, buildRun(input));
      }

      // Only the current run is slow, the other recent runs are not
      const {report} = await runPresenter(buildRun({...baselineInputs[0], start: 10_000, taskDuration: 3}));
      const openPage = report.steps.find(step => step.key === 'case|open page|0')!;

      expect(report.recentRuns).toHaveLength(3);
      expect(report.baselineRuns).toHaveLength(3);
      expect(report.message).toContain('latest 3 run(s)');
      expect(openPage.changes.find(change => change.metric === 'TaskDuration')).toBeUndefined();
    });

    it('should report a change that persists across the recent runs', async () => {
      const inputs = [...baselineInputs, {...baselineInputs[0], start: 4000, taskDuration: 3}, {...baselineInputs[1], start: 5000, taskDuration: 3}];
      for (const [index, input] of inputs.entries()) {
        writeRun(`run-${index}.json`, buildRun(input));
      }

      const {report} = await runPresenter(buildRun({...baselineInputs[0], start: 10_000, taskDuration: 3}));
      const openPage = report.steps.find(step => step.key === 'case|open page|0')!;

      expect(openPage.changes.find(change => change.metric === 'TaskDuration')).toStrictEqual(expect.objectContaining({
        status: 'increased', current: 3, baselineMedian: 1, recentRuns: 3, baselineRuns: 3,
      }));
    });

    it('should report missing and new steps of the current run', async () => {
      writeRun('run-0.json', buildRun(baselineInputs[0]));
      const current = withRenamedStep(buildRun(baselineInputs[1]), 'renamed step');

      const {report} = await runPresenter(current);
      const step = (key: string) => report.steps.find(s => s.key === key);

      expect(report.status).toBe('low-confidence');
      expect(step('case|open page|0')).toStrictEqual(expect.objectContaining({status: 'missing', duration: expect.objectContaining({status: 'missing'}) as unknown}));
      expect(step('case|renamed step|0')?.status).toBe('new');
    });

    it('should skip the string values of the app state', async () => {
      writeRun('run-0.json', withAppState(buildRun(baselineInputs[0]), 'false'));

      const {closed, report} = await runPresenter(withAppState(buildRun(baselineInputs[1]), 'true'));

      expect(closed).toBe(true);
      expect(report.steps.find(step => step.key === 'case|open page|0')?.status).toBe('unchanged');
      expect(JSON.stringify(report)).not.toContain('appState');
      expect(fs.readdirSync(historyDir).map(file => fs.readFileSync(path.join(historyDir, file), 'utf8')).join('')).not.toContain('appState');
    });

    it('should only compare runs measured under the same conditions', async () => {
      const throttled = (chunks: ResultAccumulator[]) => {
        const [first, ...rest] = chunks;
        return [{case: {TEST_CASE_PARENT: {...first!['case']!['TEST_CASE_PARENT']!, conditions: {cpuSlowdown: 4, disableCache: false, description: 'CPU 4x slowdown'}}}}, ...rest];
      };

      writeRun('run-0.json', buildRun(baselineInputs[0]));
      writeRun('run-1.json', throttled(buildRun(baselineInputs[1])));

      const {report, html} = await runPresenter(throttled(buildRun({...baselineInputs[2], start: 10_000})));

      expect(report.conditions).toBe('CPU 4x slowdown');
      expect(report.baselineRuns.map(run => run.file)).toStrictEqual(['run-1.json']);
      expect(report.excludedRuns).toStrictEqual([{file: 'run-0.json', reason: 'Different measurement conditions: unthrottled'}]);
      expect(html).toContain('Measured under: CPU 4x slowdown.');
    });

    it('should merge the repeats of a test into its first repeat by the median', async () => {
      const repeat = (caseId: string, repeatEachIndex: number, taskDuration: number) => asRepeat(
        buildRun({...baselineInputs[0], start: 10_000 + (repeatEachIndex * 5000), taskDuration}),
        caseId,
        repeatEachIndex,
      );

      writeRun('run-0.json', buildRun(baselineInputs[0]));
      const {report} = await runPresenter([...repeat('case', 0, 1), ...repeat('case-repeat-1', 1, 3), ...repeat('case-repeat-2', 2, 2)]);

      const openPage = report.steps.find(step => step.key === 'case|open page|0');
      expect(report.steps.map(step => step.key)).not.toContain('case-repeat-1');
      expect(openPage?.changes.find(change => change.metric === 'TaskDuration')).toStrictEqual(expect.objectContaining({current: 2, status: 'increased'}));
      const entities = summarizeEntities(repeat('case', 0, 1), 0.05);
      expect(mergeRepeats(entities, new Map(), 0.05)).toStrictEqual(entities);
    });

    it('should provide the report and the metadata of the runs', async () => {
      const withMetadata = (chunks: ResultAccumulator[]) => {
        const [first, ...rest] = chunks;
        return [{case: {TEST_CASE_PARENT: {...first!['case']!['TEST_CASE_PARENT']!, metadata: {commit: 'abc123'}}}}, ...rest];
      };

      writeRun('run-0.json', withMetadata(buildRun(baselineInputs[0])));
      const presenter = new nativePresenters.comparisonPresenter({historyDir, outputDir});
      for (const chunk of withMetadata(buildRun({...baselineInputs[1], start: 10_000}))) {
        // eslint-disable-next-line no-await-in-loop -- presenters expect the chunks in order of measurement
        await presenter.write(chunk);
      }

      const report = await presenter.getReport();
      const {runs: [history]} = await loadHistory(historyDir, []);

      expect(report?.status).toBe('low-confidence');
      expect(await presenter.getReport()).toBe(report);
      expect(history?.metadata).toStrictEqual({commit: 'abc123'});
      expect(await new nativePresenters.comparisonPresenter({historyDir, outputDir}).getReport()).toBeUndefined();
    });

    it('should mark the current run as baseline without history', async () => {
      const {closed, report} = await runPresenter(buildRun(baselineInputs[0]));

      expect(closed).toBe(true);
      expect(report.status).toBe('no-baseline');
      expect(report.steps.map(({status, changes}) => ({status, changes}))).toStrictEqual(report.steps.map(() => ({status: 'new', changes: []})));
    });

    it('should not compare a current run without the required metrics', async () => {
      writeRun('run-0.json', buildRun(baselineInputs[0]));
      const {report} = await runPresenter([{case: {TEST_CASE_PARENT: performance('suite > test', {})}}] as ResultAccumulator[]);

      expect(report.status).toBe('invalid-current-run');
      expect(report.message).toContain('JSHeapUsedSize');
      expect(report.steps).toStrictEqual([]);
    });

    it('should not create a run without writes', async () => {
      const presenter = new nativePresenters.comparisonPresenter({historyDir, outputDir});

      expect(await presenter.close()).toBe(true);
      expect(fs.readdirSync(historyDir)).toStrictEqual([]);
      expect(fs.readdirSync(outputDir)).toStrictEqual([]);
    });

    it('should not treat the reports as history when they are written into the history directory', async () => {
      outputDir = historyDir;
      await runPresenter(buildRun(baselineInputs[0]));
      const {report} = await runPresenter(buildRun(baselineInputs[1]));

      expect(report.excludedRuns).toStrictEqual([]);
      expect(report.baselineRuns).toHaveLength(1);
    });

    it('should keep the reports of a previous run on delete without writes', async () => {
      await runPresenter(buildRun(baselineInputs[0]));
      const presenter = new nativePresenters.comparisonPresenter({historyDir, outputDir});

      expect(await presenter.delete()).toBe(true);
      expect(fs.readdirSync(historyDir)).toHaveLength(1);
      expect(fs.readdirSync(outputDir)).toStrictEqual(['performance-comparison.html', 'performance-comparison.json']);
    });

    it('should generate the reports only once', async () => {
      const {presenter} = await runPresenter(buildRun(baselineInputs[0]));
      fs.rmSync(path.join(outputDir, 'performance-comparison.json'));

      expect(await presenter.close()).toBe(true);
      expect(fs.existsSync(path.join(outputDir, 'performance-comparison.json'))).toBe(false);
    });

    it('should remove the current run and reports on delete', async () => {
      const {presenter} = await runPresenter(buildRun(baselineInputs[0]));

      expect(await presenter.delete()).toBe(true);
      expect(fs.readdirSync(historyDir)).toStrictEqual([]);
      expect(fs.readdirSync(outputDir)).toStrictEqual([]);
    });

    it('should keep the Web Vitals attribution of the latest measurement of a step', async () => {
      const run = buildRun(baselineInputs[0]);
      const attributed = (lcpElement: string) => target({
        largestContentfulPaint: 1200, lcpElement, lcpUrl: 'hero.png', lcpRenderDelay: 20, inpTarget: 'button.buy', inpEventType: 'click',
      });
      latestStopOfStep(run).stopMetrics.push(attributed('img#hero'));
      // Older measurement of the same step
      run[1]!['case']!['step']!.startMetrics.push(attributed('img#old'));

      const entities = summarizeEntities(run, 0.05);
      const {report, html} = await runPresenter(run);

      expect({openPage: entities['case|open page|0']?.attribution, submitForm: entities['case|submit form|0']?.attribution}).toStrictEqual({
        openPage: {
          lcp: {element: 'img#hero', url: 'hero.png'},
          inp: {target: 'button.buy', eventType: 'click'},
        },
        submitForm: undefined,
      });
      expect(entities['case|open page|0']?.metrics['lcpRenderDelay']).toStrictEqual(expect.objectContaining({kind: 'total', value: 20}));
      expect(entities['case|open page|0']?.metrics).not.toHaveProperty('lcpElement');
      expect(report.steps.flatMap(step => step.changes).some(change => change.metric === 'lcpElement')).toBe(false);
      expect([
        html.includes('"attribution":{"lcp":{"element":"img#hero","url":"hero.png"}'),
        html.includes('<div id="attribution" class="attribution" hidden></div>'),
      ]).toStrictEqual([true, true]);
    });

    it('should keep the slowest scripts of the latest long animation frames measurement of a step', async () => {
      const run = buildRun(baselineInputs[0]);
      const scripts = [{
        sourceURL: 'app.js', sourceFunctionName: 'render', invoker: 'BUTTON.onclick', invokerType: 'event-listener', duration: 140, forcedStyleAndLayoutDuration: 15, count: 2,
      }];
      latestStopOfStep(run).stopMetrics.push(target({loafCount: 2, loafTopScripts: JSON.stringify(scripts)}));
      run[1]!['case']!['step']!.startMetrics.push(target({loafCount: 0, loafTopScripts: '[]'}));
      run.at(-2)!['case']!['second']!.stopMetrics.push(target({loafTopScripts: 'not json'}));

      const entities = summarizeEntities(run, 0.05);
      const {html} = await runPresenter(run);

      expect(entities['case|open page|0']?.longAnimationFrameScripts).toStrictEqual(scripts);
      expect(entities['case|submit form|0']?.longAnimationFrameScripts).toBeUndefined();
      expect(entities['case|open page|0']?.metrics).not.toHaveProperty('loafTopScripts');
      expect(html).toContain('"scripts":[{"sourceURL":"app.js"');
      expect(html).toContain('<div id="scripts" class="scripts" hidden></div>');
    });

    it('should embed Chart.js into the visual report unless disabled', async () => {
      const {html} = await runPresenter(buildRun(baselineInputs[0]));
      expect(html).toContain('Chart.js v4');
      expect(html).not.toContain('cdn.jsdelivr.net');

      const presenter = new nativePresenters.comparisonPresenter({
        historyDir, outputDir, inlineAssets: false, visualReportOutputFile: 'cdn.html',
      });
      for (const chunk of buildRun({...baselineInputs[1], start: 10_000})) {
        // eslint-disable-next-line no-await-in-loop -- presenters expect the chunks in order of measurement
        await presenter.write(chunk);
      }

      await presenter.close();
      expect(fs.readFileSync(path.join(outputDir, 'cdn.html'), 'utf8')).toMatch(/cdn\.jsdelivr\.net\/npm\/chart\.js@4\.\d+\.\d+\//);
    });

    it('should escape data embedded into the html', async () => {
      const run = buildRun(baselineInputs[0]);
      run[0]!['case']!['TEST_CASE_PARENT']!.name = '</script><script>alert(1)</script>';
      const {html} = await runPresenter(run);

      expect(html).not.toContain('</script><script>alert(1)');
    });

    it('should report changed store actions without changing the status of the step', async () => {
      for (const [index, input] of baselineInputs.entries()) {
        writeRun(`run-${index}.json`, withStoreActions(buildRun(input), 'load'));
      }

      const {report, html} = await runPresenter(withStoreActions(buildRun({...baselineInputs[0], start: 10_000}), 'load,<b>loadUser</b>'));
      const openPage = report.steps.find(step => step.key === 'case|open page|0');

      expect({
        signatures: report.signatures?.map(({entityKey, status, changes, added}) => ({
          entityKey, status, changes, added,
        })),
        status: openPage?.status,
        signatureChanges: openPage?.signatureChanges?.map(({metric, status}) => ({metric, status})),
      }).toStrictEqual({
        signatures: [{
          entityKey: 'case|open page|0', status: 'changed', changes: ['added'], added: ['<b>loadUser</b>'],
        }],
        status: 'unchanged',
        signatureChanges: [{metric: 'storeActions:sequence', status: 'changed'}],
      });
      expect(html).toContain('Store actions: added &lt;b&gt;loadUser&lt;/b&gt; (+1)');
    });

    it('should report no store action changes without a baseline', async () => {
      const {report} = await runPresenter(withStoreActions(buildRun(baselineInputs[0]), 'load'));

      expect(report.steps.map(step => step.signatureChanges)).toStrictEqual(report.steps.map(() => []));
    });

    describe('event log', () => {
      const navigation = {kind: 'navigation', text: 'https://shop.com/'};
      const request = {kind: 'request', text: 'GET https://shop.com/api'};
      const consoleError = {kind: 'console', text: 'error:<b>failed</b>'};

      // Event log file next to the history, as the observer writes it with an `outputDir`
      const writeEventLog = (file: string, entries: unknown[]) => {
        const filePath = path.join(path.dirname(historyDir), file);
        fs.writeFileSync(filePath, JSON.stringify(entries));
        return filePath;
      };

      const compareEventLog = async (baseline: {signature: string; file?: string}, current: {signature: string; file?: string}) => {
        fs.rmSync(historyDir, {recursive: true, force: true});
        fs.mkdirSync(historyDir);
        for (const [index, input] of baselineInputs.entries()) {
          writeRun(`run-${index}.json`, withEventLog(buildRun(input), baseline));
        }

        const {report, html} = await runPresenter(withEventLog(buildRun({...baselineInputs[0], start: 10_000, taskDuration: 2}), current));
        return {report, html, changes: report.steps.find(step => step.key === 'case|open page|0')?.signatureChanges};
      };

      it('should report a changed sequence without changing the verdict or the message', async () => {
        const changed = await compareEventLog({signature: 'baseline'}, {signature: 'current'});
        const unchanged = await compareEventLog({signature: 'baseline'}, {signature: 'baseline'});
        const verdictOf = ({message, steps}: typeof changed.report) => ({message, statuses: steps.map(step => step.status)});

        expect(verdictOf(changed.report)).toStrictEqual(verdictOf(unchanged.report));
        expect([changed.changes, unchanged.changes]).toStrictEqual([[{
          metric: 'eventLogSignature', status: 'changed', changes: ['sequenceChanged'], added: [], addedCount: 0, removed: [], removedCount: 0,
        }], []]);
      });

      it('should name the first divergent event when both event logs can be read', async () => {
        const baselineFile = writeEventLog('baseline-events.json', [navigation, request]);
        const recentFile = path.relative(process.cwd(), writeEventLog('current-events.json', [navigation, consoleError, request]));
        const {changes, html} = await compareEventLog({signature: 'baseline', file: baselineFile}, {signature: 'current', file: recentFile});

        expect(changes).toStrictEqual([{
          metric: 'eventLogSignature',
          status: 'changed',
          changes: ['added'],
          added: ['console "error:<b>failed</b>"'],
          addedCount: 1,
          removed: [],
          removedCount: 0,
          baselineFile,
          recentFile,
          firstDivergence: {
            index: 1, baseline: 'request "GET https://shop.com/api"', recent: 'console "error:<b>failed</b>"', baselineLength: 2, recentLength: 3,
          },
        }]);
        expect({escaped: html.includes('error:&lt;b&gt;failed&lt;/b&gt;'), raw: html.includes('<b>failed</b>')}).toStrictEqual({escaped: true, raw: false});
      });
    });

    it('should classify small changes within the noise as noisy', async () => {
      for (const [index, input] of baselineInputs.entries()) {
        writeRun(`run-${index}.json`, buildRun(input));
      }

      // CpuProfileActiveTime = 21 (baseline median = 20, spread ≈ 1.48),
      // a 5% increase with a z-score of about 0.7
      const {report} = await runPresenter(buildRun({
        start: 10_000, taskDuration: 1, heapSamples: Array.from({length: 12}, () => 100), networkRequests: 10, cpuActiveTime: 21,
      }));
      const openPage = report.steps.find(step => step.key === 'case|open page|0')!;

      expect(openPage.status).toBe('noisy');
      expect(openPage.changes).toStrictEqual([]);
    });

    it('should write the same reports whether the runs carry snapshots or not', async () => {
      vi.useFakeTimers({toFake: ['Date'], now: 50_000});
      const compare = async (prepare: (chunks: ResultAccumulator[]) => ResultAccumulator[]) => {
        fs.rmSync(historyDir, {recursive: true, force: true});
        fs.rmSync(outputDir, {recursive: true, force: true});
        fs.mkdirSync(historyDir);
        for (const [index, input] of baselineInputs.entries()) {
          writeRun(`run-${index}.json`, prepare(buildRun(input)));
        }

        const {report, html} = await runPresenter(prepare(buildRun({...baselineInputs[1], start: 10_000, taskDuration: 2})));
        return {report: JSON.stringify(report), html};
      };

      const without = await compare(chunks => chunks);
      const withSnapshotsReports = await compare(withSnapshots);
      vi.useRealTimers();

      expect(withSnapshotsReports).toStrictEqual(without);
      expect(without.report).toContain('"status":"increased"');
    });

    it('should pull the history from the store before it is read', async () => {
      const store = new HistoryStoreFixture();
      store.pull.mockImplementation(async () => {
        writeRun('run-0.json', buildRun(baselineInputs[0]));
      });
      const presenter = new nativePresenters.comparisonPresenter({historyDir, outputDir, historyStore: store.store});
      for (const chunk of buildRun({...baselineInputs[1], start: 10_000})) {
        // eslint-disable-next-line no-await-in-loop -- presenters expect the chunks in order of measurement
        await presenter.write(chunk);
      }

      const report = await presenter.getReport();

      expect({status: report?.status, baselineRuns: report?.baselineRuns.map(run => run.file)}).toStrictEqual({
        status: 'low-confidence', baselineRuns: ['run-0.json'],
      });
      expect(store.pull.mock.calls).toStrictEqual([[historyDir]]);
    });

    it('should warn about a failing pull and compare against the local history', async () => {
      const warning = vi.spyOn(Logger, 'warning').mockImplementation(() => {});
      const store = new HistoryStoreFixture();
      store.pull.mockRejectedValue(new Error('remote unreachable'));
      writeRun('run-0.json', buildRun(baselineInputs[0]));
      const presenter = new nativePresenters.comparisonPresenter({historyDir, outputDir, historyStore: store.store});
      for (const chunk of buildRun({...baselineInputs[1], start: 10_000})) {
        // eslint-disable-next-line no-await-in-loop -- presenters expect the chunks in order of measurement
        await presenter.write(chunk);
      }

      const closed = await presenter.close();
      const report = await presenter.getReport();

      expect({closed, status: report?.status, reports: fs.readdirSync(outputDir)}).toStrictEqual({
        closed: true, status: 'low-confidence', reports: ['performance-comparison.html', 'performance-comparison.json'],
      });
      expect(warning.mock.calls).toStrictEqual([['Failed to pull the comparison history: Error: remote unreachable']]);
      warning.mockRestore();
    });

    describe('history store push', () => {
      const storedPresenter = async (store: HistoryStoreFixture, maxHistoryRuns = 200) => {
        const presenter = new nativePresenters.comparisonPresenter({
          historyDir, outputDir, historyStore: store.store, maxHistoryRuns,
        });
        for (const chunk of buildRun({...baselineInputs[0], start: 10_000})) {
          // eslint-disable-next-line no-await-in-loop -- presenters expect the chunks in order of measurement
          await presenter.write(chunk);
        }

        return {presenter, runFile: presenter['runFile']};
      };

      it('should push the written run before the report exists', async () => {
        const store = new HistoryStoreFixture();
        const seen: {written: boolean; report: boolean} = {written: false, report: false};
        store.push.mockImplementation(async ({directory, written}) => {
          seen.written = fs.existsSync(path.join(directory, written[0]!));
          seen.report = fs.existsSync(path.join(outputDir, 'performance-comparison.json'));
        });
        const {presenter, runFile} = await storedPresenter(store);

        expect(await presenter.close()).toBe(true);
        expect({calls: store.push.mock.calls, seen}).toStrictEqual({
          calls: [[{directory: historyDir, written: [runFile], deleted: []}]],
          seen: {written: true, report: false},
        });
      });

      it('should push the names of the pruned records', async () => {
        const store = new HistoryStoreFixture();
        const files = [0, 1, 2].map(index => `performance-run-2026-01-01T00-00-0${index}.000Z.json`);
        for (const [index, file] of files.entries()) {
          writeRun(file, buildRun(baselineInputs[index]!));
        }

        const {presenter, runFile} = await storedPresenter(store, 2);
        await presenter.close();

        expect(store.push.mock.calls).toStrictEqual([[{directory: historyDir, written: [runFile], deleted: [files[1], files[0]]}]]);
        expect(new Set(fs.readdirSync(historyDir))).toStrictEqual(new Set([files[2], runFile]));
      });

      it('should push even when the comparison throws', async () => {
        const error = vi.spyOn(Logger, 'error').mockImplementation(() => {});
        const store = new HistoryStoreFixture();
        const {presenter, runFile} = await storedPresenter(store);
        Object.assign(presenter, {
          async compare() {
            throw new Error('broken comparison');
          },
        });

        expect(await presenter.close()).toBe(false);
        expect(store.push.mock.calls).toStrictEqual([[{directory: historyDir, written: [runFile], deleted: []}]]);
        error.mockRestore();
      });

      it('should warn about a failing push and still write the reports', async () => {
        const warning = vi.spyOn(Logger, 'warning').mockImplementation(() => {});
        const store = new HistoryStoreFixture();
        store.push.mockRejectedValue(new Error('remote read-only'));
        const {presenter} = await storedPresenter(store);

        expect({closed: await presenter.close(), reports: fs.readdirSync(outputDir)}).toStrictEqual({
          closed: true, reports: ['performance-comparison.html', 'performance-comparison.json'],
        });
        expect(warning.mock.calls).toStrictEqual([['Failed to push the comparison history: Error: remote read-only']]);
        warning.mockRestore();
      });

      it('should push the deletion of a discarded run', async () => {
        const store = new HistoryStoreFixture();
        const {presenter, runFile} = await storedPresenter(store);

        expect(await presenter.delete()).toBe(true);
        expect({calls: store.push.mock.calls, history: fs.readdirSync(historyDir)}).toStrictEqual({
          calls: [
            [{directory: historyDir, written: [runFile], deleted: []}],
            [{directory: historyDir, written: [], deleted: [runFile]}],
          ],
          history: [],
        });
      });

      it('should not push on delete without writes', async () => {
        const store = new HistoryStoreFixture();
        const presenter = new nativePresenters.comparisonPresenter({historyDir, outputDir, historyStore: store.store});

        expect(await presenter.delete()).toBe(true);
        expect(store.push.mock.calls).toStrictEqual([]);
      });

      it('should warn about a failing push of a deletion and still delete', async () => {
        const warning = vi.spyOn(Logger, 'warning').mockImplementation(() => {});
        const store = new HistoryStoreFixture();
        store.push.mockRejectedValue(new Error('remote read-only'));
        const {presenter} = await storedPresenter(store);

        expect({deleted: await presenter.delete(), history: fs.readdirSync(historyDir), warnings: warning.mock.calls.length}).toStrictEqual({
          deleted: true, history: [], warnings: 2,
        });
        warning.mockRestore();
      });
    });
  });
});
