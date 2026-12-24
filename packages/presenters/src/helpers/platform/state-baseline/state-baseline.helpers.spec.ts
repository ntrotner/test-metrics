/* eslint-disable @typescript-eslint/naming-convention -- the paths are the dotted keys of a flattened state */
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
} from '@test-metrics/core';
import {
  isUpdateRequested,
  readStateBaseline,
  type StateBaseline,
  writeStateBaseline,
} from '.';

describe('state baseline file', () => {
  let root: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'state-baseline-'));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    fs.rmSync(root, {recursive: true, force: true});
  });

  it('reads a file that does not exist as missing', async () => {
    expect(await readStateBaseline(path.join(root, 'state-baseline.json'))).toStrictEqual({status: 'missing'});
  });

  it('reads a file that is no json as invalid and logs its path without its content', async () => {
    const filePath = path.join(root, 'state-baseline.json');
    fs.writeFileSync(filePath, '{"version":1,"entries":{"key":{"token":"hunter2"');
    const error = vi.spyOn(Logger, 'error').mockReturnValue(undefined);

    expect({
      result: await readStateBaseline(filePath),
      logged: error.mock.calls,
    }).toStrictEqual({result: {status: 'invalid', reason: 'Not valid JSON'}, logged: [[`Invalid state baseline ${filePath}: Not valid JSON`]]});
  });

  it('reads a directory as invalid, not as missing', async () => {
    vi.spyOn(Logger, 'error').mockReturnValue(undefined);

    expect(await readStateBaseline(root)).toStrictEqual({status: 'invalid', reason: 'Unreadable file: EISDIR'});
  });

  it('reads another version and another shape as invalid without logging values', async () => {
    const versionFile = path.join(root, 'version.json');
    const shapeFile = path.join(root, 'shape.json');
    fs.writeFileSync(versionFile, '{"version":2,"entries":{}}');
    fs.writeFileSync(shapeFile, '{"version":1,"entries":{"key":{"password":42}}}');
    const error = vi.spyOn(Logger, 'error').mockReturnValue(undefined);

    expect({
      results: [await readStateBaseline(versionFile), await readStateBaseline(shapeFile)],
      logged: error.mock.calls,
    }).toStrictEqual({
      results: [
        {status: 'invalid', reason: 'Unsupported version, expected 1'},
        {status: 'invalid', reason: 'Not a state baseline of string paths per entry'},
      ],
      logged: [
        [`Invalid state baseline ${versionFile}: Unsupported version, expected 1`],
        [`Invalid state baseline ${shapeFile}: Not a state baseline of string paths per entry`],
      ],
    });
  });

  it('reads a valid baseline', async () => {
    const filePath = path.join(root, 'state-baseline.json');
    fs.writeFileSync(filePath, '{"version":1,"entries":{"chromium > test :: step":{"flags.beta":"true"}}}');

    expect(await readStateBaseline(filePath)).toStrictEqual({
      status: 'ok',
      baseline: {version: 1, entries: {'chromium > test :: step': {'flags.beta': 'true'}}},
    });
  });

  it('writes a baseline into a new directory that reads back unchanged', async () => {
    const filePath = path.join(root, 'nested', 'dir', 'state-baseline.json');
    const baseline: StateBaseline = {version: 1, entries: {'test :: step': {'items.0.id': '1', 'user.name': 'Ada'}}};
    await writeStateBaseline(filePath, baseline);

    expect(await readStateBaseline(filePath)).toStrictEqual({status: 'ok', baseline});
  });

  it('reads back a written baseline whose state has top-level keys named like prototype keys', async () => {
    const filePath = path.join(root, 'state-baseline.json');
    const snapshot = Object.fromEntries([['constructor', 'Store'], ['prototype', 'none'], ['__proto__', 'null']]);
    const baseline: StateBaseline = {version: 1, entries: {'test :: step': snapshot}};
    await writeStateBaseline(filePath, baseline);

    expect(await readStateBaseline(filePath)).toStrictEqual({status: 'ok', baseline});
  });

  it('writes entries and paths sorted, indented by two spaces and with a trailing newline', async () => {
    const filePath = path.join(root, 'state-baseline.json');
    await writeStateBaseline(filePath, {version: 1, entries: {'b :: step': {z: '1', a: '2'}, 'a :: step': {}}});

    expect(fs.readFileSync(filePath, 'utf8')).toStrictEqual([
      '{',
      '  "version": 1,',
      '  "entries": {',
      '    "a :: step": {},',
      '    "b :: step": {',
      '      "a": "2",',
      '      "z": "1"',
      '    }',
      '  }',
      '}',
      '',
    ].join('\n'));
  });

  it('requests an update by the option or by UPDATE_STATE_BASELINE=1 only', () => {
    const byEnvironment = ['1', '0', '', 'true', undefined].map(value => {
      vi.stubEnv('UPDATE_STATE_BASELINE', value);
      return isUpdateRequested(undefined, process.env);
    });

    expect({
      byEnvironment,
      byOption: isUpdateRequested(true, {}),
      optionFalse: isUpdateRequested(false, {}),
    }).toStrictEqual({
      byEnvironment: [true, false, false, false, false],
      byOption: true,
      optionFalse: false,
    });
  });
});
