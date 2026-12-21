/* eslint-disable @typescript-eslint/naming-convention -- the test data uses the CDP metric names */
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
} from '@test-metrics/core';
import {
  nativePresenters,
} from '..';

const entry = (stepId: string, name: string, end: number, metric: Record<string, number> = {}) => ({
  [stepId]: {
    name,
    startMetrics: [],
    stopMetrics: [{type: 'page', metric}],
    samplingMetrics: [],
    startMeasurement: 1000,
    endMeasurement: end,
  },
});

const chunks: ResultAccumulator[] = [
  {case: entry('id-open', 'Open, then wait', 1250, {JSHeapUsedSize: 2048, totalNetworkTransferSize: 4096})},
  {case: entry('TEST_CASE_PARENT', ' > chromium > Profile', 2500, {largestContentfulPaint: 640})},
];

describe('CSV presenter', () => {
  let outputDir: string;

  beforeEach(() => {
    outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'csv-presenter-'));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(outputDir, {recursive: true, force: true});
  });

  const run = async (options: Partial<ConstructorParameters<typeof nativePresenters.csvPresenter>[0]> = {}) => {
    const presenter = new nativePresenters.csvPresenter({outputDir: path.join(outputDir, 'reports'), outputFile: 'metrics.csv', ...options});
    for (const chunk of chunks) {
      // eslint-disable-next-line no-await-in-loop -- presenters expect the chunks in order of measurement
      await presenter.write(chunk);
    }

    const closed = await presenter.close();
    return {presenter, closed, filePath: path.join(outputDir, 'reports', 'metrics.csv')};
  };

  it('writes the header and a row per test or step and metric into a new output directory on close', async () => {
    const {closed, filePath} = await run();

    expect({closed, csv: fs.readFileSync(filePath, 'utf8')}).toStrictEqual({
      closed: true,
      csv: [
        'test,step,metric,value,unit',
        'chromium > Profile,,duration,1500,ms',
        'chromium > Profile,,largestContentfulPaint,640,ms',
        'chromium > Profile,"Open, then wait",duration,250,ms',
        'chromium > Profile,"Open, then wait",JSHeapUsedSize,2048,bytes',
        'chromium > Profile,"Open, then wait",totalNetworkTransferSize,4096,bytes',
        '',
      ].join('\r\n'),
    });
  });

  it('writes only the metrics of the option after the duration', async () => {
    const {filePath} = await run({metrics: ['JSHeapUsedSize']});

    expect(fs.readFileSync(filePath, 'utf8').split('\r\n')).toStrictEqual([
      'test,step,metric,value,unit',
      'chromium > Profile,,duration,1500,ms',
      'chromium > Profile,"Open, then wait",duration,250,ms',
      'chromium > Profile,"Open, then wait",JSHeapUsedSize,2048,bytes',
      '',
    ]);
  });

  it('writes the file once when closed twice', async () => {
    const writeFile = vi.spyOn(fs.promises, 'writeFile');
    const {presenter} = await run();

    expect({closedAgain: await presenter.close(), writes: writeFile.mock.calls.length}).toStrictEqual({closedAgain: true, writes: 1});
  });

  it('removes the file on delete', async () => {
    const {presenter, filePath} = await run();

    expect({deleted: await presenter.delete(), exists: fs.existsSync(filePath)}).toStrictEqual({deleted: true, exists: false});
  });

  it('returns false when the file cannot be written', async () => {
    vi.spyOn(fs.promises, 'writeFile').mockRejectedValue(new Error('disk full'));
    const error = vi.spyOn(Logger, 'error').mockImplementation(() => {});
    const {closed} = await run();

    expect({closed, logged: error.mock.calls.map(([message]) => String(message))})
      .toStrictEqual({closed: false, logged: ['Failed to write CSV report: Error: disk full']});
  });
});
