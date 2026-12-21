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
} from '@test-metrics/core';
import {
  ReportFile,
} from './report-file.helpers';

describe('ReportFile', () => {
  let outputDir: string;

  beforeEach(() => {
    outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'report-file-'));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(outputDir, {recursive: true, force: true});
  });

  it('renders and writes the report once however often it is closed', async () => {
    const render = vi.fn(() => 'report');
    const afterWrite = vi.fn(async () => {});
    const filePath = path.join(outputDir, 'report.txt');
    const file = new ReportFile({
      filePath, description: 'test report', render, createDirectory: false, afterWrite,
    });

    const closed = [await file.close(), await file.close()];

    expect({
      closed, text: fs.readFileSync(filePath, 'utf8'), renders: render.mock.calls.length, afterWrite: afterWrite.mock.calls,
    }).toStrictEqual({
      closed: [true, true], text: 'report', renders: 1, afterWrite: [['report']],
    });
  });

  it('creates the missing folder of the report', async () => {
    const filePath = path.join(outputDir, 'nested', 'reports', 'report.txt');
    const file = new ReportFile({
      filePath, description: 'test report', render: async () => 'report', createDirectory: true,
    });

    expect({closed: await file.close(), text: fs.readFileSync(filePath, 'utf8')}).toStrictEqual({closed: true, text: 'report'});
  });

  it('logs a failed write and returns false', async () => {
    const error = vi.spyOn(Logger, 'error').mockImplementation(() => {});
    const file = new ReportFile({
      filePath: path.join(outputDir, 'missing', 'report.txt'), description: 'test report', render: () => 'report', createDirectory: false,
    });

    expect({closed: await file.close(), logged: error.mock.calls.length}).toStrictEqual({closed: false, logged: 1});
    expect(error.mock.calls[0]?.[0]).toMatch(/^Failed to write test report: Error: ENOENT/);
  });

  it('removes the report on delete, after it was written', async () => {
    const filePath = path.join(outputDir, 'report.txt');
    const file = new ReportFile({
      filePath, description: 'test report', render: () => 'report', createDirectory: false,
    });

    expect({deleted: await file.delete(), exists: fs.existsSync(filePath)}).toStrictEqual({deleted: true, exists: false});
  });
});
