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
  readEventLog,
} from '.';

describe('event log file', () => {
  let directory: string;

  beforeEach(async () => {
    directory = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'event-log-file-'));
    vi.spyOn(Logger, 'warning').mockImplementation(() => undefined);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await fs.promises.rm(directory, {recursive: true, force: true});
  });

  it('reads the entries of a valid file in order', async () => {
    const file = path.join(directory, 'step.json');
    await fs.promises.writeFile(file, JSON.stringify([{kind: 'navigation', text: 'https://example.com/'}, {kind: 'console', text: 'error:boom'}]));

    expect(await readEventLog(file)).toStrictEqual([{kind: 'navigation', text: 'https://example.com/'}, {kind: 'console', text: 'error:boom'}]);
  });

  it('warns and returns undefined for a missing file', async () => {
    const file = path.join(directory, 'missing.json');

    expect(await readEventLog(file)).toBeUndefined();
    expect(vi.mocked(Logger.warning).mock.calls[0]?.[0]).toMatch(/missing\.json/u);
  });

  it('warns and returns undefined for invalid json', async () => {
    const file = path.join(directory, 'broken.json');
    await fs.promises.writeFile(file, '[{"kind": ');

    expect(await readEventLog(file)).toBeUndefined();
    expect(vi.mocked(Logger.warning).mock.calls[0]?.[0]).toMatch(/broken\.json/u);
  });

  it('warns and returns undefined for json that is not a list of entries', async () => {
    const file = path.join(directory, 'shape.json');
    await fs.promises.writeFile(file, JSON.stringify([{kind: 'dialog', text: 'x'}]));

    expect(await readEventLog(file)).toBeUndefined();
    expect(vi.mocked(Logger.warning).mock.calls[0]?.[0]).toMatch(/shape\.json/u);
  });
});
