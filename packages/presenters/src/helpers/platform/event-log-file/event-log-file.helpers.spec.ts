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
  type SignatureComparison,
} from '../../../comparison/comparison.interfaces';
import {
  readEventLog,
  withEventLogDiff,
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

  describe('withEventLogDiff', () => {
    const navigation = {kind: 'navigation', text: 'https://example.com/'};
    const request = {kind: 'request', text: 'GET https://example.com/api'};
    const changed: SignatureComparison = {
      entityKey: 'case', entityName: 'checkout', metric: 'eventLogSignature', status: 'changed', changes: ['sequenceChanged'], added: [], addedCount: 0, removed: [], removedCount: 0,
    };

    /**
     * Verdict of a changed event log whose two files hold the entries
     *
     * @param baseline entries of the baseline file
     * @param recent entries of the recent file
     */
    const withFiles = async (baseline: unknown[], recent: unknown[]): Promise<SignatureComparison> => {
      const baselineFile = path.join(directory, 'baseline.json');
      const recentFile = path.join(directory, 'recent.json');
      await fs.promises.writeFile(baselineFile, JSON.stringify(baseline));
      await fs.promises.writeFile(recentFile, JSON.stringify(recent));
      return {...changed, baselineFile, recentFile};
    };

    it('names the first divergent event of a changed order', async () => {
      const comparison = await withFiles([navigation, request], [request, navigation]);

      expect(await withEventLogDiff(comparison)).toStrictEqual({
        ...comparison,
        changes: ['reordered'],
        firstDivergence: {
          index: 0, baseline: 'navigation "https://example.com/"', recent: 'request "GET https://example.com/api"', baselineLength: 2, recentLength: 2,
        },
      });
    });

    it('tells events of another kind with the same text apart', async () => {
      const {added, removed} = await withEventLogDiff(await withFiles([{kind: 'console', text: 'x'}], [{kind: 'error', text: 'x'}]));

      expect({added, removed}).toStrictEqual({added: ['error "x"'], removed: ['console "x"']});
    });

    it('keeps the verdict without both files, with an unreadable one or with equal entries', async () => {
      const equal = await withFiles([request], [request]);
      const missing = {...equal, recentFile: path.join(directory, 'missing.json')};
      const bare = {...changed, baselineFile: equal.baselineFile};

      expect(await Promise.all([equal, missing, bare].map(async comparison => withEventLogDiff(comparison)))).toStrictEqual([equal, missing, bare]);
    });
  });
});
