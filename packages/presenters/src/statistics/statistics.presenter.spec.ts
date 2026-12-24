/* eslint-disable @typescript-eslint/naming-convention -- the test data uses the result keys of the reporter */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';
import {
  type ResultAccumulator,
} from '@test-metrics/core';
import {
  nativePresenters,
} from '..';

/**
 * Chunks of one execution of a test with two steps of the same name and one other step
 */
const execution = (caseId: string, repeatEachIndex: number, retry: number, lcp: number): ResultAccumulator[] => [
  {
    [caseId]: {
      TEST_CASE_PARENT: {
        name: 'Profile', startMetrics: [], stopMetrics: [], samplingMetrics: [], startMeasurement: 0, endMeasurement: 0, execution: {repeatEachIndex, retry},
      },
    },
  },
  ...['open', 'open', 'close'].map((step, index): ResultAccumulator => ({
    [caseId]: {
      [`${step}-${index}`]: {
        name: step,
        startMetrics: [],
        stopMetrics: [{type: 'worker', metric: {largestContentfulPaint: 1}}, {type: 'page', metric: {largestContentfulPaint: lcp + index, title: 'text'}}],
        samplingMetrics: [],
        startMeasurement: index * 100,
        endMeasurement: (index * 100) + lcp,
      },
    },
  })),
  {
    [caseId]: {
      TEST_CASE_PARENT: {
        name: 'Profile', startMetrics: [], stopMetrics: [], samplingMetrics: [], startMeasurement: 0, endMeasurement: 1000,
      },
    },
  },
];

describe('Statistics presenter', () => {
  let outputDir: string;

  beforeEach(() => {
    outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'statistics-presenter-'));
  });

  afterEach(() => {
    fs.rmSync(outputDir, {recursive: true, force: true});
  });

  const generate = async (chunks: ResultAccumulator[], options = {}) => {
    const presenter = new nativePresenters.statisticsPresenter({outputDir, outputFile: 'statistics.json', ...options});
    for (const chunk of chunks) {
      // eslint-disable-next-line no-await-in-loop -- presenters expect the chunks in order of measurement
      await presenter.write(chunk);
    }

    expect(await presenter.close()).toBe(true);
    const report: unknown = JSON.parse(fs.readFileSync(path.join(outputDir, 'statistics.json'), 'utf8'));
    return {presenter, report};
  };

  it('should compute statistics across the repeats of a test, without retries', async () => {
    const {report} = await generate([
      ...execution('repeat-0', 0, 0, 100),
      ...execution('repeat-1', 1, 0, 200),
      ...execution('repeat-2', 2, 0, 600),
      ...execution('repeat-2', 2, 1, 5000),
      ...execution('retry', 3, 1, 9000),
    ]);

    expect(report).toMatchObject({
      percentiles: [0.5, 0.75, 0.95],
      tests: [{
        name: 'Profile',
        executions: 3,
        test: {metrics: {entityDuration: {count: 3, min: 1000, max: 1000}}},
        steps: [
          // Page values are preferred and string metrics are left out
          // The retry of repeat-2 is a separate execution, which is left out
          {
            name: 'open',
            occurrence: 0,
            executions: 3,
            metrics: {
              largestContentfulPaint: {
                count: 3, min: 100, max: 600, mean: 300, p50: 200, p75: 400, p95: 560,
              },
            },
          },
          {name: 'open', occurrence: 1, executions: 3},
          {name: 'close', occurrence: 0, executions: 3},
        ],
      }],
    });
    expect(report).toHaveProperty(['tests', 0, 'steps', 0, 'metrics', 'largestContentfulPaint', 'mad'], expect.any(Number));
    expect(report).not.toHaveProperty(['tests', 0, 'steps', 0, 'metrics', 'title']);
  });

  it('should skip the string values of the app state', async () => {
    const {report} = await generate([{
      state: {
        TEST_CASE_PARENT: {
          name: 'State', startMetrics: [], stopMetrics: [], samplingMetrics: [], startMeasurement: 0, endMeasurement: 1000,
        },
        'open-0': {
          name: 'open',
          startMetrics: [],
          stopMetrics: [{type: 'page', metric: {largestContentfulPaint: 100, 'appState:flags.beta': 'true', 'appState:items.0.id': '7'}}],
          samplingMetrics: [],
          startMeasurement: 0,
          endMeasurement: 100,
        },
      },
    }]);

    expect(report).toMatchObject({tests: [{steps: [{name: 'open', metrics: {largestContentfulPaint: {count: 1, min: 100}}}]}]});
    expect(report).not.toHaveProperty(['tests', 0, 'steps', 0, 'metrics', 'appState:flags.beta']);
    expect(report).not.toHaveProperty(['tests', 0, 'steps', 0, 'metrics', 'appState:items.0.id']);
  });

  it('should include retries and custom percentiles on request', async () => {
    const {report} = await generate([...execution('a', 0, 0, 100), ...execution('b', 0, 1, 300)], {includeRetries: true, percentiles: [0.9], pretty: true});

    expect(report).toMatchObject({tests: [{executions: 2}]});
    expect(report).toHaveProperty(['tests', 0, 'steps', 2, 'metrics', 'largestContentfulPaint'], expect.objectContaining({count: 2, p90: 282}));
    expect(fs.readFileSync(path.join(outputDir, 'statistics.json'), 'utf8')).toContain('\n  "schemaVersion": 1');
  });

  it('should leave out the string metrics of the store actions', async () => {
    const chunks = execution('a', 0, 0, 100).map(chunk => structuredClone(chunk));
    for (const step of Object.values(chunks[1]!['a']!)) {
      step.stopMetrics.push({type: 'page', metric: {'storeActions:count': 1, 'storeActions:sequence': 'load', 'storeActions:payloadDigest': 'digest'}});
    }

    const {report} = await generate(chunks);

    expect({
      count: JSON.stringify(report).includes('storeActions:count'),
      sequence: JSON.stringify(report).includes('storeActions:sequence'),
      digest: JSON.stringify(report).includes('storeActions:payloadDigest'),
    }).toStrictEqual({count: true, sequence: false, digest: false});
  });

  it('should throw on invalid percentiles and delete its output', async () => {
    expect(() => new nativePresenters.statisticsPresenter({outputDir, outputFile: 'statistics.json', percentiles: [1.5]})).toThrow('Invalid percentile');

    const {presenter} = await generate(execution('a', 0, 0, 100));
    await presenter.delete();
    expect(fs.existsSync(path.join(outputDir, 'statistics.json'))).toBe(false);
  });

  it('should report a failure to write', async () => {
    const presenter = new nativePresenters.statisticsPresenter({outputDir: path.join(outputDir, 'missing'), outputFile: 'statistics.json'});

    expect(await presenter.close()).toBe(false);
  });
});
