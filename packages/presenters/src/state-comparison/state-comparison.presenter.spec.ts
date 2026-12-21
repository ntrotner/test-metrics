/* eslint-disable @typescript-eslint/naming-convention -- the keys are dotted state paths and `<test> :: <step>` entries */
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
  testCaseParent,
  type ResultAccumulator,
  type TestPerformance,
} from '@test-metrics/core';
import {
  nativePresenters,
} from '..';

/**
 * Chunk like the reporter writes it, with one stop measurement of the given metrics
 */
const chunk = (caseId: string, stepId: string, name: string, metric: Record<string, string | number>): ResultAccumulator => ({
  [caseId]: {
    [stepId]: {
      name,
      startMetrics: [],
      stopMetrics: [{id: 'page', metric}],
      samplingMetrics: [],
      startMeasurement: 0,
      endMeasurement: 0,
    } satisfies TestPerformance,
  },
});

/**
 * Parse a file the presenter wrote
 *
 * @param file JSON file
 */
function readJson(file: string): unknown {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

describe('State comparison presenter', () => {
  let outputDir: string;
  let baselineFile: string;
  let reportFile: string;
  let markdownFile: string;

  beforeEach(() => {
    outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'state-comparison-'));
    baselineFile = path.join(outputDir, 'baseline', 'state-baseline.json');
    reportFile = path.join(outputDir, 'state-comparison.json');
    markdownFile = path.join(outputDir, 'state-comparison.md');
    vi.stubEnv('UPDATE_STATE_BASELINE', '');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    fs.rmSync(outputDir, {recursive: true, force: true});
  });

  /**
   * Run a presenter over the chunks and close it
   *
   * @param chunks written in order
   * @param options extra options of the presenter
   */
  async function run(chunks: ResultAccumulator[], options: {update?: boolean; failOnDiff?: boolean; ignorePaths?: string[]; maskPaths?: Record<string, string>} = {}) {
    const presenter = new nativePresenters.stateComparisonPresenter({
      baselineFile, outputDir, outputFile: 'state-comparison.json', ...options,
    });
    for (const content of chunks) {
      // eslint-disable-next-line no-await-in-loop -- the chunks arrive in order
      await presenter.write(content);
    }

    await presenter.close();
    return presenter;
  }

  const testChunk = (metric: Record<string, string | number>) => chunk('case-1', testCaseParent, 'chromium > spec.ts > checkout', metric);
  const stepChunk = (metric: Record<string, string | number>) => chunk('case-1', 'step-1', 'add item', metric);

  it('should create the baseline when it is missing and pass', async () => {
    await run([testChunk({'appState:flags.beta': 'false', JSHeapUsedSize: 100}), stepChunk({'appState:cart.items.0.id': '7'})]);
    expect({baseline: readJson(baselineFile), report: readJson(reportFile)}).toStrictEqual({
      baseline: {
        version: 1,
        entries: {
          'chromium > spec.ts > checkout': {'flags.beta': 'false'},
          'chromium > spec.ts > checkout :: add item': {'cart.items.0.id': '7'},
        },
      },
      report: {
        version: 1, failed: false, baselineCreated: true, baselineUpdated: false, entries: {},
      },
    });
  });

  it('should write the baseline sorted with two spaces and a trailing newline', async () => {
    await run([testChunk({'appState:b': '2', 'appState:a': '1'})]);
    expect(fs.readFileSync(baselineFile, 'utf8')).toBe('{\n  "version": 1,\n  "entries": {\n    "chromium > spec.ts > checkout": {\n      "a": "1",\n      "b": "2"\n    }\n  }\n}\n');
  });

  it('should find no difference in an identical second run', async () => {
    await run([stepChunk({'appState:flags.beta': 'true'})]);
    await run([stepChunk({'appState:flags.beta': 'true'})]);
    expect(readJson(reportFile)).toStrictEqual({
      version: 1, failed: false, baselineCreated: false, baselineUpdated: false, entries: {},
    });
  });

  it('should report added, removed and changed paths per entry in JSON and Markdown', async () => {
    await run([stepChunk({'appState:flags.beta': 'false', 'appState:user.name': 'Ada'})]);
    const error = vi.spyOn(Logger, 'error').mockReturnValue();
    await run([stepChunk({'appState:flags.beta': 'true', 'appState:items.0.id': '1'})]);
    const markdown = fs.readFileSync(markdownFile, 'utf8');
    expect({
      report: readJson(reportFile),
      lines: ['flags.beta: false → true', 'items.0.id: (none) → 1', 'user.name: Ada → (none)'].map(line => markdown.includes(line)),
      errors: error.mock.calls.length,
    }).toStrictEqual({
      report: {
        version: 1,
        failed: false,
        baselineCreated: false,
        baselineUpdated: false,
        entries: {
          'case-1 :: add item': {
            added: {'items.0.id': '1'},
            removed: {'user.name': 'Ada'},
            changed: {'flags.beta': {before: 'false', after: 'true'}},
          },
        },
      },
      lines: [true, true, true],
      errors: 0,
    });
  });

  it('should fail and log with failOnDiff only when there is a difference', async () => {
    await run([stepChunk({'appState:flags.beta': 'false'})]);
    const error = vi.spyOn(Logger, 'error').mockReturnValue();
    await run([stepChunk({'appState:flags.beta': 'false'})], {failOnDiff: true});
    const identical = readJson(reportFile);
    await run([stepChunk({'appState:flags.beta': 'true'})], {failOnDiff: true});
    expect({identical, changed: readJson(reportFile), errors: error.mock.calls.length}).toMatchObject({
      identical: {failed: false},
      changed: {failed: true},
      errors: 1,
    });
  });

  it('should rewrite the baseline with the update option or UPDATE_STATE_BASELINE=1', async () => {
    await run([stepChunk({'appState:flags.beta': 'false'})]);
    await run([stepChunk({'appState:flags.beta': 'true'})], {update: true});
    const byOption = {baseline: readJson(baselineFile), report: readJson(reportFile)};
    vi.stubEnv('UPDATE_STATE_BASELINE', '1');
    await run([stepChunk({'appState:flags.beta': 'maybe'})]);
    expect({byOption, byEnvironment: readJson(baselineFile)}).toStrictEqual({
      byOption: {
        baseline: {version: 1, entries: {'case-1 :: add item': {'flags.beta': 'true'}}},
        report: {
          version: 1, failed: false, baselineCreated: false, baselineUpdated: true, entries: {},
        },
      },
      byEnvironment: {version: 1, entries: {'case-1 :: add item': {'flags.beta': 'maybe'}}},
    });
  });

  it('should leave a corrupt baseline untouched, fail and still write both reports', async () => {
    fs.mkdirSync(path.dirname(baselineFile), {recursive: true});
    fs.writeFileSync(baselineFile, '{"version": 1, "entries": {"a": {"secret-ish": 3}}}');
    const error = vi.spyOn(Logger, 'error').mockReturnValue();
    await run([stepChunk({'appState:flags.beta': 'true'})]);
    expect({
      baseline: fs.readFileSync(baselineFile, 'utf8'),
      report: readJson(reportFile),
      markdown: fs.existsSync(markdownFile),
      loggedValue: error.mock.calls.flat().some(argument => String(argument).includes('secret-ish')),
    }).toStrictEqual({
      baseline: '{"version": 1, "entries": {"a": {"secret-ish": 3}}}',
      report: {
        version: 1,
        failed: true,
        baselineCreated: false,
        baselineUpdated: false,
        baselineInvalid: 'Not a state baseline of string paths per entry',
        entries: {},
      },
      markdown: true,
      loggedValue: false,
    });
  });

  it('should keep secrets off the disk and see no difference when they rotate', async () => {
    await run([stepChunk({'appState:auth.authToken': 'first-secret', 'appState:user.id': '1'})]);
    await run([stepChunk({'appState:auth.authToken': 'rotated-secret', 'appState:user.id': '1'})]);
    const written = [baselineFile, reportFile, markdownFile].map(file => fs.readFileSync(file, 'utf8')).join('\n');
    expect({
      leaked: ['first-secret', 'rotated-secret'].some(secret => written.includes(secret)),
      baseline: readJson(baselineFile),
      entries: readJson(reportFile),
    }).toMatchObject({
      leaked: false,
      baseline: {entries: {'case-1 :: add item': {'auth.authToken': '[masked]', 'user.id': '1'}}},
      entries: {entries: {}},
    });
  });

  it('should honour ignorePaths and maskPaths in the baseline and the diff', async () => {
    const options = {ignorePaths: ['session.*'], maskPaths: {'user.lastSeen': '<date>'}};
    await run([stepChunk({'appState:session.id': 'a', 'appState:user.lastSeen': 'monday', 'appState:count': '1'})], options);
    const baseline = readJson(baselineFile);
    await run([stepChunk({'appState:session.id': 'b', 'appState:user.lastSeen': 'tuesday', 'appState:count': '1'})], options);
    expect({baseline, report: readJson(reportFile)}).toStrictEqual({
      baseline: {version: 1, entries: {'case-1 :: add item': {count: '1', 'user.lastSeen': '<date>'}}},
      report: {
        version: 1, failed: false, baselineCreated: false, baselineUpdated: false, entries: {},
      },
    });
  });

  it('should not touch the baseline when no state was collected, not even with update', async () => {
    const warning = vi.spyOn(Logger, 'warning').mockReturnValue();
    await run([stepChunk({JSHeapUsedSize: 100})], {update: true});
    expect({
      baseline: fs.existsSync(baselineFile),
      report: readJson(reportFile),
      warnings: warning.mock.calls.length,
    }).toStrictEqual({
      baseline: false,
      report: {
        version: 1, failed: false, baselineCreated: false, baselineUpdated: false, entries: {},
      },
      warnings: 1,
    });
  });

  it('should key entries by test and step name, fall back to the step id, and keep the last measurement', async () => {
    await run([
      stepChunk({'appState:count': '1'}),
      chunk('case-1', 'step-2', '', {'appState:count': '5'}),
      testChunk({JSHeapUsedSize: 1}),
      stepChunk({'appState:count': '2'}),
    ]);
    expect(readJson(baselineFile)).toStrictEqual({
      version: 1,
      entries: {
        'chromium > spec.ts > checkout :: add item': {count: '2'},
        'chromium > spec.ts > checkout :: step-2': {count: '5'},
      },
    });
  });

  it('should report an entry only in the run as added and one only in the baseline as removed', async () => {
    await run([stepChunk({'appState:count': '1'})]);
    await run([chunk('case-2', 'step-9', 'other step', {'appState:count': '1'})]);
    expect(readJson(reportFile)).toMatchObject({
      entries: {
        'case-1 :: add item': {added: {}, removed: {count: '1'}, changed: {}},
        'case-2 :: other step': {added: {count: '1'}, removed: {}, changed: {}},
      },
    });
  });

  it('should delete its reports but keep the baseline', async () => {
    await run([stepChunk({'appState:count': '1'})]);
    const presenter = await run([stepChunk({'appState:count': '2'})]);
    await presenter.delete();
    expect([baselineFile, reportFile, markdownFile].map(file => fs.existsSync(file))).toStrictEqual([true, false, false]);
  });

  it('should close only once', async () => {
    const presenter = await run([stepChunk({'appState:count': '1'})]);
    const baseline = fs.readFileSync(baselineFile, 'utf8');
    fs.rmSync(reportFile);
    const written = await presenter.write(stepChunk({'appState:count': '2'}));
    presenter['states'].push({
      caseId: 'case-1', stepId: 'step-1', name: 'add item', snapshot: {count: '3'},
    });
    expect({
      written,
      closed: await presenter.close(),
      baselineUnchanged: fs.readFileSync(baselineFile, 'utf8') === baseline,
      reports: [reportFile, markdownFile].map(file => fs.existsSync(file)),
    }).toStrictEqual({
      written: false, closed: true, baselineUnchanged: true, reports: [false, true],
    });
  });

  it('should escape Markdown and HTML and keep every path and value on one line in the Markdown report', async () => {
    await run([stepChunk({'appState:list_x[0]': 'a'})]);
    await run([stepChunk({'appState:list_x[0]': 'a|b <x> *y*\r#z\u2028`q`\u2029end\r\nlast'})]);
    expect(fs.readFileSync(markdownFile, 'utf8').split('\n').filter(line => line.startsWith('- '))).toStrictEqual([
      String.raw`- list\_x\[0\]: a → a\|b \<x\> \*y\* \#z \`q\` end last`,
    ]);
  });

  it('should be registered as stateComparisonPresenter', () => {
    expect(Object.keys(nativePresenters)).toContain('stateComparisonPresenter');
  });
});
