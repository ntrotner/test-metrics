/* eslint-disable @typescript-eslint/naming-convention -- the test data uses metric names of the observers */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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
  type ResultAccumulator,
  testCaseParent,
} from '@test-metrics/core';
import {
  nativePresenters,
} from '..';

const chunk: ResultAccumulator = {
  'case-1': {
    [testCaseParent]: {
      name: 'loads the page',
      startMetrics: [],
      stopMetrics: [{type: 'page', metric: {JSHeapUsedSize: 2048}}],
      samplingMetrics: [],
      startMeasurement: 1_734_700_000_000,
      endMeasurement: 1_734_700_000_123,
    },
  },
};

/**
 * Parse the file the presenter wrote
 *
 * @param file output file of the presenter
 */
const readJson = (file: string): unknown => JSON.parse(fs.readFileSync(file, 'utf8'));

describe('Otlp presenter', () => {
  let outputDir: string;
  let file: string;

  beforeEach(() => {
    outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'otlp-presenter-'));
    file = path.join(outputDir, 'otlp.json');
    vi.spyOn(Logger, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(outputDir, {recursive: true, force: true});
  });

  it('should write the export request of the final metrics to the file', async () => {
    const presenter = new nativePresenters.otlpPresenter({file});

    expect(await presenter.write(chunk)).toBe(true);
    expect(await presenter.close()).toBe(true);
    expect(readJson(file)).toMatchObject({
      resourceMetrics: [{scopeMetrics: [{metrics: [{name: 'JSHeapUsedSize', unit: 'By'}]}]}],
    });
  });

  it('should write the file with empty metrics without data points', async () => {
    const presenter = new nativePresenters.otlpPresenter({file});

    expect(await presenter.close()).toBe(true);
    expect(readJson(file)).toMatchObject({resourceMetrics: [{scopeMetrics: [{metrics: []}]}]});
  });

  it('should export only once when closed twice', async () => {
    const presenter = new nativePresenters.otlpPresenter({file});
    await presenter.write(chunk);
    expect(await presenter.close()).toBe(true);
    fs.rmSync(file);

    expect(await presenter.close()).toBe(true);
    expect(fs.existsSync(file)).toBe(false);
  });

  it('should reject writes after close', async () => {
    const presenter = new nativePresenters.otlpPresenter({file});
    await presenter.close();

    expect(await presenter.write(chunk)).toBe(false);
  });

  it('should log once and export nothing without endpoint and file', async () => {
    const presenter = new nativePresenters.otlpPresenter({});

    expect(Logger.error).toHaveBeenCalledOnce();
    expect(await presenter.write(chunk)).toBe(true);
    expect(await presenter.close()).toBe(false);
    expect(fs.readdirSync(outputDir)).toEqual([]);
  });

  it('should resolve false and log when the file cannot be written', async () => {
    const presenter = new nativePresenters.otlpPresenter({file: path.join(outputDir, 'missing', 'otlp.json')});
    await presenter.write(chunk);

    await expect(presenter.close()).resolves.toBe(false);
    expect(Logger.error).toHaveBeenCalled();
  });

  it('should export nothing when deleted before close', async () => {
    const presenter = new nativePresenters.otlpPresenter({file});
    await presenter.write(chunk);

    expect(await presenter.delete()).toBe(true);
    expect(await presenter.close()).toBe(true);
    expect(fs.existsSync(file)).toBe(false);
  });

  it('should remove the written file when deleted after close', async () => {
    const presenter = new nativePresenters.otlpPresenter({file});
    await presenter.write(chunk);
    await presenter.close();

    expect(await presenter.delete()).toBe(true);
    expect(fs.existsSync(file)).toBe(false);
  });
});
