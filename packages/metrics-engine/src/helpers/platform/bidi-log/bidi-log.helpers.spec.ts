import {
  mkdtemp,
  rm,
  writeFile,
} from 'node:fs/promises';
import {
  tmpdir,
} from 'node:os';
import path from 'node:path';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';
import {
  readBidiEndpoint,
} from '.';

describe('bidi log helpers', () => {
  let directory: string;

  beforeEach(async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'bidi-log-'));
  });

  afterEach(async () => {
    await rm(directory, {recursive: true, force: true});
  });

  it('should reject with an Error when the log announces no endpoint in time', async () => {
    const logPath = path.join(directory, 'firefox.log');
    await writeFile(logPath, 'RemoteAgent\tWARN\tTLS certificate errors will be ignored\n');

    await expect(readBidiEndpoint(logPath, 50)).rejects.toThrow(`No WebDriver BiDi endpoint in ${logPath} after 50 ms`);
  });

  it('should reject with an Error when the log file never appears', async () => {
    const logPath = path.join(directory, 'missing.log');

    await expect(readBidiEndpoint(logPath, 50)).rejects.toThrow(`No WebDriver BiDi endpoint in ${logPath} after 50 ms`);
  });

  it('should wait for the endpoint that Firefox logs after the first read', async () => {
    const logPath = path.join(directory, 'firefox.log');
    const endpoint = readBidiEndpoint(logPath, 2000);
    await writeFile(logPath, 'WebDriver BiDi listening on ws://127.0.0.1:9222\n');

    await expect(endpoint).resolves.toBe('ws://127.0.0.1:9222');
  });
});
