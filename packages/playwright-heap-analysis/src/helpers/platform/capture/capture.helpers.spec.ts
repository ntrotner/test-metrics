import {
  constants,
} from 'node:buffer';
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
  CDPSessionFixture,
} from '../../../fixtures';
import {
  readHeapSnapshot,
  writeHeapSnapshot,
} from './capture.helpers';

describe('Capture helpers', () => {
  let directory: string;
  let snapshotPath: string;

  beforeEach(() => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'heap-capture-'));
    snapshotPath = path.join(directory, 'before.heapsnapshot');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(directory, {recursive: true, force: true});
  });

  it('should write the chunks in the order they arrive', async () => {
    await writeHeapSnapshot(new CDPSessionFixture(['{"nodes":', '[1,', '2]}']).session, snapshotPath);

    expect(fs.readFileSync(snapshotPath, 'utf8')).toBe('{"nodes":[1,2]}');
  });

  it('should only let the owner read the snapshot, also in place of a file that others can read', async () => {
    fs.writeFileSync(snapshotPath, 'a longer snapshot of an earlier run', {mode: 0o644});

    await writeHeapSnapshot(new CDPSessionFixture(['{}']).session, snapshotPath);

    expect(fs.statSync(snapshotPath).mode.toString(8)).toBe('100600');
    expect(fs.readFileSync(snapshotPath, 'utf8')).toBe('{}');
  });

  it('should ask for a snapshot without progress events or numeric values and unsubscribe after it', async () => {
    const fixture = new CDPSessionFixture(['{}']);

    await writeHeapSnapshot(fixture.session, snapshotPath);

    expect(fixture.send.mock.calls).toStrictEqual([
      ['HeapProfiler.takeHeapSnapshot', {reportProgress: false, captureNumericValue: false}],
    ]);
    expect(fixture.on).toHaveBeenCalledOnce();
    expect(fixture.off.mock.calls).toStrictEqual(fixture.on.mock.calls);
  });

  it('should raise a failed command, unsubscribe and close the file', async () => {
    const fixture = new CDPSessionFixture();
    fixture.send.mockRejectedValue(new Error('Target page, context or browser has been closed'));
    const close = vi.spyOn(fs, 'closeSync');

    await expect(writeHeapSnapshot(fixture.session, snapshotPath)).rejects
      .toThrow(`could not write heap snapshot ${snapshotPath}: Target page, context or browser has been closed`);

    expect(fixture.on).toHaveBeenCalledOnce();
    expect(fixture.off.mock.calls).toStrictEqual(fixture.on.mock.calls);
    expect(close).toHaveBeenCalledOnce();
  });

  it('should raise the first failed write after the command, not inside of the listener', async () => {
    const fixture = new CDPSessionFixture(['{"nodes":', '[1,', '2]}']);
    const write = vi.spyOn(fs, 'writeFileSync').mockImplementationOnce(() => {
      throw new Error('ENOSPC: no space left on device, write');
    });
    const close = vi.spyOn(fs, 'closeSync');

    await expect(writeHeapSnapshot(fixture.session, snapshotPath)).rejects
      .toThrow(`could not write heap snapshot ${snapshotPath}: ENOSPC: no space left on device, write`);

    expect(fixture.send.mock.settledResults).toStrictEqual([{type: 'fulfilled', value: undefined}]);
    expect(write).toHaveBeenCalledOnce();
    expect(fixture.off.mock.calls).toStrictEqual(fixture.on.mock.calls);
    expect(close).toHaveBeenCalledOnce();
  });

  it('should raise that the snapshot can not be created', async () => {
    const fixture = new CDPSessionFixture(['{}']);
    const missingPath = path.join(directory, 'missing', 'before.heapsnapshot');

    await expect(writeHeapSnapshot(fixture.session, missingPath)).rejects
      .toThrow(`could not write heap snapshot ${missingPath}: ENOENT`);

    expect(fixture.send).not.toHaveBeenCalled();
  });

  it('should read the snapshot it wrote', async () => {
    await writeHeapSnapshot(new CDPSessionFixture(['{"strings":', '["ä"]}']).session, snapshotPath);

    expect(readHeapSnapshot(snapshotPath)).toBe('{"strings":["ä"]}');
  });

  it('should reject a missing snapshot', () => {
    expect(() => readHeapSnapshot(snapshotPath)).toThrow(`could not read heap snapshot ${snapshotPath}: ENOENT`);
  });

  it('should reject a snapshot that does not fit into one string before reading it', () => {
    fs.writeFileSync(snapshotPath, '');
    fs.truncateSync(snapshotPath, constants.MAX_STRING_LENGTH + 1);
    const read = vi.spyOn(fs, 'readFileSync');

    expect(() => readHeapSnapshot(snapshotPath)).toThrow(`could not read heap snapshot ${snapshotPath}: too large to read as one string`);

    expect(read).not.toHaveBeenCalled();
  });
});
