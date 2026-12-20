/* eslint-disable @typescript-eslint/naming-convention -- the test data uses the CDP metric names and the result keys of the reporter */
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
  type TargetMetric,
} from '@test-metrics/core';
import {
  nativePresenters,
} from '..';

const observation = (metricValue: number): TargetMetric => ({id: 'page', metric: {JSHeapUsedSize: metricValue}});

/**
 * Chunk of one execution of a test, keyed by its own case id like a repeated test.
 * `endMeasurement` is the absolute wall clock time.
 */
const execution = (caseId: string, name: string, endMeasurements: Record<string, number>): ResultAccumulator => ({
  [caseId]: Object.fromEntries(Object.entries(endMeasurements).map(([stepId, endMeasurement]) => [stepId, {
    name: stepId === 'TEST_CASE_PARENT' ? name : stepId,
    startMetrics: [observation(1)],
    stopMetrics: [],
    samplingMetrics: [],
    startMeasurement: endMeasurement,
    endMeasurement,
  }])),
});

describe('Timeline data presenter', () => {
  let outputDir: string;

  beforeEach(() => {
    outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'timeline-data-presenter-'));
  });

  afterEach(() => {
    fs.rmSync(outputDir, {recursive: true, force: true});
  });

  const generate = async (chunks: ResultAccumulator[]): Promise<unknown> => {
    const presenter = new nativePresenters.timelineDataPresenter({outputDir, outputFile: 'timeline.json'});
    for (const chunk of chunks) {
      // eslint-disable-next-line no-await-in-loop -- presenters expect the chunks in order of measurement
      await presenter.write(chunk);
    }

    await presenter.close();
    return JSON.parse(fs.readFileSync(path.join(outputDir, 'timeline.json'), 'utf8'));
  };

  it('should reset the timeline to zero for every execution of a test', async () => {
    // Same test name, but two executions with their own case id, like a repeat would produce
    const timeline = await generate([
      execution('case-a', 'Example test', {TEST_CASE_PARENT: 5000, open: 2000, close: 4000}),
      execution('case-b', 'Example test', {TEST_CASE_PARENT: 104_000, open: 101_000}),
    ]);

    // Each execution starts at zero and only spans its own duration, not the offset from the first one
    expect(timeline).toStrictEqual([
      expect.objectContaining({name: 'Example test', execution: 'case-a', timestamp: 3000}),
      expect.objectContaining({name: 'Example test', execution: 'case-a', timestamp: 0}),
      expect.objectContaining({name: 'Example test', execution: 'case-a', timestamp: 2000}),
      expect.objectContaining({name: 'Example test', execution: 'case-b', timestamp: 3000}),
      expect.objectContaining({name: 'Example test', execution: 'case-b', timestamp: 0}),
    ]);
  });
});
