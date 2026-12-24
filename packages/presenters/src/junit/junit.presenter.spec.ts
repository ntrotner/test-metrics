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
  type BudgetViolation,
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
  {case: entry('id-open', 'Open', 1250, {JSHeapUsedSize: 2048, totalNetworkTransferSize: 4096})},
  {case: entry('TEST_CASE_PARENT', ' > chromium > Profile', 2500, {largestContentfulPaint: 640})},
];

const violation: BudgetViolation = {
  metric: 'JSHeapUsedSize', name: 'Open', actual: 2048, limit: 1, direction: 'max',
};

describe('JUnit presenter', () => {
  let outputDir: string;

  beforeEach(() => {
    outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'junit-presenter-'));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(outputDir, {recursive: true, force: true});
  });

  const run = async (options: Partial<ConstructorParameters<typeof nativePresenters.junitPresenter>[0]> = {}, violations?: BudgetViolation[]) => {
    const presenter = new nativePresenters.junitPresenter({outputDir: path.join(outputDir, 'reports'), outputFile: 'junit.xml', ...options});
    for (const chunk of chunks) {
      // eslint-disable-next-line no-await-in-loop -- presenters expect the chunks in order of measurement
      await presenter.write(chunk);
    }

    if (violations) {
      await presenter.onBudgetViolations(violations);
    }

    const closed = await presenter.close();
    return {presenter, closed, filePath: path.join(outputDir, 'reports', 'junit.xml')};
  };

  it('writes the tests and steps with their metrics into a new output directory on close', async () => {
    const {closed, filePath} = await run();

    expect({closed, xml: fs.readFileSync(filePath, 'utf8')}).toStrictEqual({
      closed: true,
      xml: [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<testsuites name="Performance report" tests="2" failures="0" errors="0" skipped="0" time="1.5">',
        '  <testsuite name="Performance report" tests="2" failures="0" errors="0" skipped="0" time="1.5">',
        '    <testcase classname="chromium &gt; Profile" name="chromium &gt; Profile" time="1.5">',
        '      <properties>',
        '        <property name="duration" value="1500"/>',
        '        <property name="largestContentfulPaint" value="640"/>',
        '      </properties>',
        '      <system-out>duration: 1.50 s',
        'largestContentfulPaint: 640 ms</system-out>',
        '    </testcase>',
        '    <testcase classname="chromium &gt; Profile" name="Open" time="0.25">',
        '      <properties>',
        '        <property name="duration" value="250"/>',
        '        <property name="JSHeapUsedSize" value="2048"/>',
        '        <property name="totalNetworkTransferSize" value="4096"/>',
        '      </properties>',
        '      <system-out>duration: 250 ms',
        'JSHeapUsedSize: 2.0 kB',
        'totalNetworkTransferSize: 4.0 kB</system-out>',
        '    </testcase>',
        '  </testsuite>',
        '</testsuites>',
        '',
      ].join('\n'),
    });
  });

  it('writes budget violations as failures of the step they name', async () => {
    const {filePath} = await run({title: 'Budgets', metrics: []}, [violation]);
    const xml = fs.readFileSync(filePath, 'utf8');

    expect(xml.split('\n').filter(line => /<testsuites|<failure/.test(line))).toStrictEqual([
      '<testsuites name="Budgets" tests="2" failures="1" errors="0" skipped="0" time="1.5">',
      '      <failure message="Budget violation: metric &quot;JSHeapUsedSize&quot; = 2048 &gt; 1 (test: &quot;Open&quot;)" type="BudgetViolation">'
      + 'Budget violation: metric &quot;JSHeapUsedSize&quot; = 2048 &gt; 1 (test: &quot;Open&quot;)</failure>',
    ]);
  });

  it('writes budget violations into system-out without failures when asked to', async () => {
    const {filePath} = await run({metrics: [], violationsAs: 'system-out'}, [violation]);
    const xml = fs.readFileSync(filePath, 'utf8');

    expect({
      failures: xml.includes('<failure'),
      suite: xml.split('\n')[1],
      out: xml.includes('duration: 250 ms\nBudget violation: metric &quot;JSHeapUsedSize&quot; = 2048 &gt; 1 (test: &quot;Open&quot;)</system-out>'),
    }).toStrictEqual({
      failures: false,
      suite: '<testsuites name="Performance report" tests="2" failures="0" errors="0" skipped="0" time="1.5">',
      out: true,
    });
  });

  it('writes no failures when the run has no budgets', async () => {
    const {filePath} = await run();

    expect(fs.readFileSync(filePath, 'utf8')).toMatch(/<testsuite name="Performance report" tests="2" failures="0" errors="0"/);
  });

  it('writes the file only once when closed twice', async () => {
    const writeFile = vi.spyOn(fs.promises, 'writeFile');
    const {presenter, filePath} = await run();
    fs.rmSync(filePath);

    expect({closed: await presenter.close(), exists: fs.existsSync(filePath), writes: writeFile.mock.calls.length}).toStrictEqual({closed: true, exists: false, writes: 1});
  });

  it('deletes the report', async () => {
    const {presenter, filePath} = await run();

    expect({deleted: await presenter.delete(), exists: fs.existsSync(filePath)}).toStrictEqual({deleted: true, exists: false});
  });

  it('reports a failure to write', async () => {
    const error = vi.spyOn(Logger, 'error').mockImplementation(() => {});
    const blocked = path.join(outputDir, 'blocked');
    fs.writeFileSync(blocked, '');
    const presenter = new nativePresenters.junitPresenter({outputDir: blocked, outputFile: 'junit.xml'});

    expect({closed: await presenter.close(), logged: error.mock.calls.map(([message]) => String(message).split(':')[0])})
      .toStrictEqual({closed: false, logged: ['Failed to write JUnit report']});
  });
});
