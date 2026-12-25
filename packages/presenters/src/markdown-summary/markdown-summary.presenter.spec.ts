/* eslint-disable @typescript-eslint/naming-convention -- the test data uses the CDP metric names */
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
} from 'vitest';
import {
  type BudgetViolation,
  type ResultAccumulator,
} from '@test-metrics/core';
import {
  nativePresenters,
} from '..';
import {
  ComparisonPresenterFixture,
} from '../comparison/comparison.presenter.fixture';

const entry = (name: string, start: number, end: number, stopMetrics: Array<{type?: string; metric: Record<string, string | number>}>, extra: Record<string, unknown> = {}) => ({
  [name === 'test' ? 'TEST_CASE_PARENT' : `id-${name}`]: {
    name: name === 'test' ? ' > chromium > example.spec.ts > Profile' : name,
    startMetrics: [],
    stopMetrics,
    samplingMetrics: [],
    startMeasurement: start,
    endMeasurement: end,
    ...extra,
  },
});

const chunks: ResultAccumulator[] = [
  {case: entry('test', 1000, 1000, [], {metadata: {commit: 'abcdef1234567890'}})},
  {case: entry('Open | profile', 1100, 1100, [])},
  {case: entry('Open | profile', 1100, 2360, [{type: 'worker', metric: {JSHeapUsedSize: 1}}, {type: 'page', metric: {largestContentfulPaint: 1380, JSHeapUsedSize: 8_311_228, totalNetworkTransferSize: 421_888}}])},
  {case: entry('Open tab', 2400, 2500, [{type: 'page', metric: {largestContentfulPaint: 640, totalBlockingTime: 48}}])},
  {case: entry('test', 1000, 2600, [])},
];

/**
 * Copy of a chunk whose stop measurements carry snapshots, one of them named like a rendered metric
 *
 * @param chunk chunk of the test `case`
 */
function withSnapshots(chunk: ResultAccumulator): ResultAccumulator {
  const copy = structuredClone(chunk);
  for (const step of Object.values(copy['case'] ?? {})) {
    for (const measurement of step.stopMetrics) {
      measurement.snapshots = {store: {cart: [{sku: 'a-1', quantity: 2}]}, largestContentfulPaint: 'not a number'};
    }
  }

  return copy;
}

const report = {
  status: 'ok',
  message: 'Compared 2 step(s): 1 regressed',
  steps: [
    {
      key: 'case', kind: 'test', status: 'mixed', changes: [],
    },
    {
      key: 'case|Open | profile|0', kind: 'step', status: 'regressed', changes: [{metric: 'largestContentfulPaint', relativeChange: 0.234}],
    },
    {
      key: 'case|Open tab|0', kind: 'step', status: 'improved', changes: [{metric: 'TaskDuration', relativeChange: -0.1}],
    },
  ],
};

describe('Markdown summary presenter', () => {
  let outputDir: string;
  let stepSummary: string | undefined;

  beforeEach(() => {
    outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'markdown-summary-presenter-'));
    stepSummary = process.env['GITHUB_STEP_SUMMARY'];
    delete process.env['GITHUB_STEP_SUMMARY'];
  });

  afterEach(() => {
    fs.rmSync(outputDir, {recursive: true, force: true});
    if (stepSummary === undefined) {
      delete process.env['GITHUB_STEP_SUMMARY'];
    } else {
      process.env['GITHUB_STEP_SUMMARY'] = stepSummary;
    }
  });

  const render = async (options: Partial<ConstructorParameters<typeof nativePresenters.markdownSummaryPresenter>[0]> = {}, violations?: BudgetViolation[]) => {
    const presenter = new nativePresenters.markdownSummaryPresenter({outputDir, outputFile: 'summary.md', ...options});
    for (const chunk of chunks) {
      // eslint-disable-next-line no-await-in-loop -- presenters expect the chunks in order of measurement
      await presenter.write(chunk);
    }

    if (violations) {
      await presenter.onBudgetViolations(violations);
    }

    expect(await presenter.close()).toBe(true);
    return {presenter, markdown: fs.readFileSync(path.join(outputDir, 'summary.md'), 'utf8')};
  };

  it('should render tests and steps with their duration and metrics', async () => {
    const {markdown} = await render();

    expect(markdown).toBe([
      '## Performance report',
      '',
      '2 step(s) · commit `abcdef1`',
      '',
      '| Test / step | Duration | LCP | TBT | JS heap | Transfer |',
      '|---|---:|---:|---:|---:|---:|',
      '| **chromium > example.spec.ts > Profile** | 1.60 s | – | – | – | – |',
      String.raw`| Open \| profile | 1.26 s | 1.38 s | – | 7.9 MB | 412.0 kB |`,
      '| Open tab | 100 ms | 640 ms | 48 ms | – | – |',
      '',
    ].join('\n'));
  });

  it('should skip the string values of the app state, even as a column', async () => {
    const presenter = new nativePresenters.markdownSummaryPresenter({outputDir, outputFile: 'summary.md', metrics: ['appState:flags.beta', 'largestContentfulPaint']});
    await presenter.write({case: entry('Open tab', 2400, 2500, [{type: 'page', metric: {largestContentfulPaint: 640, 'appState:flags.beta': 'true'}}])});

    expect(await presenter.close()).toBe(true);
    expect(fs.readFileSync(path.join(outputDir, 'summary.md'), 'utf8').split('\n').slice(4, 7)).toStrictEqual([
      '| Test / step | Duration | appState:flags.beta | LCP |',
      '|---|---:|---:|---:|',
      '| Open tab | 100 ms | – | 640 ms |',
    ]);
  });

  it('should render the same summary whether the measurements carry snapshots or not', async () => {
    const {markdown: without} = await render();
    const presenter = new nativePresenters.markdownSummaryPresenter({outputDir, outputFile: 'with-snapshots.md'});
    for (const chunk of chunks) {
      // eslint-disable-next-line no-await-in-loop -- presenters expect the chunks in order of measurement
      await presenter.write(withSnapshots(chunk));
    }

    await presenter.close();

    expect(fs.readFileSync(path.join(outputDir, 'with-snapshots.md'), 'utf8')).toStrictEqual(without);
  });

  it('should add the verdicts of the comparison and the budget violations', async () => {
    const comparison = new ComparisonPresenterFixture();
    comparison.getReport.mockResolvedValue(report);
    const {markdown} = await render({comparison: comparison.presenter, metrics: ['largestContentfulPaint'], title: 'Perf'}, [{
      metric: 'largestContentfulPaint', name: 'Open | profile', actual: 3120, limit: 2500, direction: 'max', unit: 'ms',
    }]);

    // Every part is in the summary, the list names the missing ones
    expect([
      '## Perf\n\n2 step(s) · 1 regressed · 1 improved · 0 mixed · 1 budget violation(s) · commit `abcdef1`\n\n> Compared 2 step(s): 1 regressed\n',
      '| Test / step | Duration | LCP | Verdict |\n|---|---:|---:|---|',
      String.raw`| Open \| profile | 1.26 s | 1.38 s | 🔴 regressed (+23 % LCP) |`,
      '| Open tab | 100 ms | 640 ms | 🟢 improved (-10 % TaskDuration) |',
      '| **chromium > example.spec.ts > Profile** | 1.60 s | – | 🟡 mixed |',
      String.raw`### Budget violations` + '\n\n' + String.raw`- metric "largestContentfulPaint" = 3120 > 2500 (ms) (test: "Open \| profile")`,
    ].filter(part => !markdown.includes(part))).toStrictEqual([]);
  });

  it('should list the escaped signature changes of the steps after the table', async () => {
    const comparison = new ComparisonPresenterFixture();
    const signatureChanges = [{
      metric: 'storeActions:sequence', status: 'changed', changes: ['added'], added: ['<b>loadUser</b>'], addedCount: 1, removed: [], removedCount: 0,
    }];
    comparison.getReport.mockResolvedValue({...report, steps: [report.steps[0], {...report.steps[1], name: 'Open | profile', signatureChanges}, report.steps[2]]});
    const {markdown} = await render({comparison: comparison.presenter, metrics: []});

    expect(markdown.endsWith('\n### Sequence changes\n\n' + String.raw`- Open \| profile: Store actions: added &lt;b&gt;loadUser&lt;/b&gt; (+1)` + '\n')).toBe(true);
  });

  it('should leave out the signature changes without any', async () => {
    const comparison = new ComparisonPresenterFixture();
    comparison.getReport.mockResolvedValue(report);
    const {markdown} = await render({comparison: comparison.presenter, metrics: []});

    expect(markdown).not.toContain('Sequence changes');
  });

  it('should render relative violations and skipped budget rules without counting the skips as violations', async () => {
    const presenter = new nativePresenters.markdownSummaryPresenter({outputDir, outputFile: 'summary.md', metrics: []});
    await presenter.onBudgetViolations([
      {
        metric: 'largestContentfulPaint',
        name: 'Open tab',
        actual: 700,
        limit: 660,
        direction: 'max',
        unit: 'ms',
        relative: {
          baseline: 600, allowed: 0.1, change: 0.1667, condition: 'unthrottled', baselineRuns: 20,
        },
      },
      {
        metric: 'cumulativeLayoutShift',
        name: 'Open tab',
        actual: 0.05,
        limit: 0,
        direction: 'max',
        unit: 'score',
        relative: {
          baseline: 0, allowed: 0.5, condition: 'unthrottled', baselineRuns: 3,
        },
      },
    ]);
    await presenter.onBudgetSkipped([
      {
        metric: 'largestContentfulPaint', namePattern: '*', relative: {max: 0.1}, name: 'Open | profile', testName: 'Profile', condition: 'CPU 4x slowdown', baselineRuns: 2, minBaselineRuns: 3,
      },
      {
        metric: 'totalBlockingTime',
        namePattern: 'Open*',
        aggregate: 'p75',
        relative: {max: 0.2},
        condition: 'unthrottled',
        baselineRuns: 0,
        reason: 'No presenter resolves baselines, configure the comparisonPresenter',
      },
    ]);
    await presenter.close();
    const markdown = fs.readFileSync(path.join(outputDir, 'summary.md'), 'utf8');

    expect(markdown).toContain('0 step(s) · 2 budget violation(s) · 2 budget rule(s) skipped\n');
    expect(markdown).toContain([
      '### Budget violations',
      '',
      '- metric "largestContentfulPaint" = 700 > 660 (ms) (baseline 600 + 10% allowed, change +16.67%, median of 20 run(s) under "unthrottled") (test: "Open tab")',
      '- metric "cumulativeLayoutShift" = 0.05 > 0 (score) (baseline 0 + 50% allowed, change undefined for a baseline of 0, median of 3 run(s) under "unthrottled") (test: "Open tab")',
      '',
      '### Skipped budget rules',
      '',
      String.raw`- metric "largestContentfulPaint" relative to the baseline has 2 of 3 required baseline run(s) under "CPU 4x slowdown" (test: "Profile > Open \| profile")`,
      '- metric "totalBlockingTime" p75 relative to the baseline has no baseline under "unthrottled": No presenter resolves baselines, configure the comparisonPresenter (tests: "Open*")',
      '',
    ].join('\n'));
  });

  it('should list the escaped unchecked and partly unchecked budget rules after the skipped ones', async () => {
    const presenter = new nativePresenters.markdownSummaryPresenter({outputDir, outputFile: 'summary.md', metrics: []});
    await presenter.onBudgetSkipped([{
      metric: 'largestContentfulPaint', namePattern: '*', relative: {max: 0.1}, condition: 'unthrottled', baselineRuns: 0,
    }]);
    await presenter.onBudgetUnchecked([
      {
        kind: 'unchecked', reason: 'no-match', metric: 'JSHeapUsedSize', namePattern: 'Open <b>|*',
      },
      {
        kind: 'partly-unchecked',
        metric: 'totalBlockingTime',
        namePattern: '*',
        aggregate: 'p75',
        executions: 2,
        uncheckedExecutions: 1,
        identities: [{name: 'Open | <i>tab</i>', testName: 'Profile'}],
      },
    ]);
    await presenter.close();
    const markdown = fs.readFileSync(path.join(outputDir, 'summary.md'), 'utf8');

    expect(markdown).toContain('0 step(s) · 1 budget rule(s) skipped · 1 budget rule(s) unchecked · 1 budget rule(s) partly unchecked\n');
    expect(markdown.slice(markdown.indexOf('### Skipped')).split('\n').slice(3)).toStrictEqual([
      '',
      '### Unchecked budget rules',
      '',
      String.raw`- unchecked: metric &quot;JSHeapUsedSize&quot; of tests matching &quot;Open &lt;b&gt;\|*&quot;: no measured test or step matched the pattern`,
      '- partly unchecked: metric &quot;totalBlockingTime&quot; p75 of tests matching &quot;*&quot;: '
      + String.raw`1 of 2 execution(s) without a value (tests: &quot;Profile &gt; Open \| &lt;i&gt;tab&lt;/i&gt;&quot;)`,
      '',
    ]);
  });

  it('should add nothing about unchecked budget rules when every rule was checked', async () => {
    const {markdown: without} = await render({}, []);
    const presenter = new nativePresenters.markdownSummaryPresenter({outputDir, outputFile: 'checked.md'});
    for (const chunk of chunks) {
      // eslint-disable-next-line no-await-in-loop -- presenters expect the chunks in order of measurement
      await presenter.write(chunk);
    }

    await presenter.onBudgetViolations([]);
    await presenter.onBudgetUnchecked([]);
    await presenter.close();

    expect(fs.readFileSync(path.join(outputDir, 'checked.md'), 'utf8')).toBe(without);
  });

  it('should label the repeats of a test and give them the verdict of the merged first repeat', async () => {
    const comparison = new ComparisonPresenterFixture();
    comparison.getReport.mockResolvedValue(report);
    const presenter = new nativePresenters.markdownSummaryPresenter({
      outputDir, outputFile: 'summary.md', metrics: ['largestContentfulPaint'], comparison: comparison.presenter,
    });
    for (const [caseId, offset] of [['case', 0], ['case-repeat-1', 5000]] as const) {
      // eslint-disable-next-line no-await-in-loop -- presenters expect the chunks in order of measurement
      await presenter.write({
        [caseId]: {
          ...entry('test', 1000 + offset, 2600 + offset, [], {execution: {repeatEachIndex: offset / 5000, retry: 0}}),
          ...entry('Open tab', 2400 + offset, 2500 + offset, [{type: 'page', metric: {largestContentfulPaint: 640 + offset}}]),
        },
      });
    }

    await presenter.close();
    const markdown = fs.readFileSync(path.join(outputDir, 'summary.md'), 'utf8');

    expect(markdown).toContain('| **chromium > example.spec.ts > Profile (repeat 1)** | 1.60 s | – | 🟡 mixed |\n| Open tab | 100 ms | 640 ms | 🟢 improved (-10 % TaskDuration) |');
    expect(markdown).toContain('| **chromium > example.spec.ts > Profile (repeat 2)** | 1.60 s | – | 🟡 mixed |\n| Open tab | 100 ms | 5.64 s | 🟢 improved (-10 % TaskDuration) |');
  });

  it('should label the coverage metrics in the header and in the changes of a verdict', async () => {
    const comparison = new ComparisonPresenterFixture();
    comparison.getReport.mockResolvedValue({
      status: 'ok',
      message: 'Compared 1 step(s): 1 regressed',
      steps: [{
        key: 'case|Load page|0', kind: 'step', status: 'regressed', changes: [{metric: 'jsUnusedBytes', relativeChange: 0.5}],
      }],
    });
    const coverageChunk = {
      case: entry('Load page', 1000, 1100, [{
        metric: {
          jsUnusedPercent: 33.33, cssUnusedPercent: 50, jsUnusedBytes: 4096, cssUnusedBytes: 2048,
        },
      }]),
    };
    const tableLines = async (options: Partial<ConstructorParameters<typeof nativePresenters.markdownSummaryPresenter>[0]>, outputFile: string) => {
      const presenter = new nativePresenters.markdownSummaryPresenter({outputDir, outputFile, ...options});
      await presenter.write(coverageChunk);
      await presenter.close();
      return fs.readFileSync(path.join(outputDir, outputFile), 'utf8').split('\n').filter(line => line.startsWith('|'));
    };

    expect({
      coverage: await tableLines({metrics: ['jsUnusedPercent', 'cssUnusedPercent', 'jsUnusedBytes', 'cssUnusedBytes'], comparison: comparison.presenter}, 'coverage.md'),
      defaults: await tableLines({}, 'defaults.md'),
    }).toStrictEqual({
      coverage: [
        '| Test / step | Duration | JS unused % | CSS unused % | JS unused | CSS unused | Verdict |',
        '|---|---:|---:|---:|---:|---:|---|',
        '| Load page | 100 ms | 33.33 | 50 | 4.0 kB | 2.0 kB | 🔴 regressed (+50 % JS unused) |',
      ],
      defaults: [
        '| Test / step | Duration | LCP | TBT | JS heap | Transfer |',
        '|---|---:|---:|---:|---:|---:|',
        '| Load page | 100 ms | – | – | – | – |',
      ],
    });
  });

  it('should append to the GitHub Actions job summary and write only once', async () => {
    const summaryFile = path.join(outputDir, 'step-summary.md');
    process.env['GITHUB_STEP_SUMMARY'] = summaryFile;

    const {presenter, markdown} = await render();
    await presenter.close();
    expect(fs.readFileSync(summaryFile, 'utf8')).toBe(`${markdown}\n`);

    fs.rmSync(summaryFile);
    await render({githubStepSummary: false});
    expect(fs.existsSync(summaryFile)).toBe(false);
  });

  it('should delete the summary', async () => {
    const {presenter} = await render();

    await presenter.delete();

    expect(fs.existsSync(path.join(outputDir, 'summary.md'))).toBe(false);
  });

  it('should report a failure to write', async () => {
    const presenter = new nativePresenters.markdownSummaryPresenter({outputDir: path.join(outputDir, 'missing'), outputFile: 'summary.md'});

    expect(await presenter.close()).toBe(false);
  });
});
