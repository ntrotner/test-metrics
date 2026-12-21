import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  renderComparisonHtml,
} from './comparison.template';
import {
  type ComparisonReport,
  type RunSummary,
} from './comparison.interfaces';

const hostileName = '</script><script>alert(1)</script>\u2028';

const report: ComparisonReport = {
  schemaVersion: 1,
  generatedAt: '2026-12-20T00:00:00.000Z',
  status: 'ok',
  message: '',
  currentRun: {id: 'run-2', file: 'run-2.json', startedAt: '2026-12-20T00:00:00.000Z'},
  conditions: '<b>"cpu 4x"</b> & \'slow 3g\'',
  recentRuns: [],
  baselineRuns: [],
  excludedRuns: [],
  settings: {
    requiredMetrics: [], bandPercentile: 0.05, recentRuns: 3, baselineWindow: 20, relativeThreshold: 0.1, zScoreThreshold: 2, minBaselineRuns: 3,
  },
  steps: [{
    key: 'case', kind: 'test', testId: 'case', testName: hostileName, order: 0, name: hostileName, status: 'new', duration: {status: 'new'}, changes: [],
  }],
};

const run = (id: string, startedAt: number, duration: number): RunSummary => ({
  id, file: `${id}.json`, startedAt, entities: {
    case: {
      key: 'case', kind: 'test', testId: 'case', testName: hostileName, order: 0, duration, metrics: {
        entityDuration: {
          kind: 'cumulative', value: duration, lower: duration, upper: duration, median: duration, observations: 1,
        },
      },
    },
  },
});

const hostileEvent = '<img src=x onerror=alert(1)>';

const changedReport: ComparisonReport = {
  ...report,
  steps: [
    {
      ...report.steps[0]!,
      sequence: {
        status: 'sequence-changed',
        current: 'current-signature',
        baseline: 'baseline-signature',
        firstDivergence: {
          index: 1, baselineLength: 2, currentLength: 2, current: {kind: 'console', text: hostileEvent}, description: `#2: baseline request GET / -> current console ${hostileEvent}`,
        },
      },
    },
    {
      ...report.steps[0]!,
      key: 'case|step|0',
      kind: 'step',
      name: 'Open & close',
      sequence: {status: 'sequence-changed', current: '<current>', baseline: '<baseline>'},
    },
    {
      ...report.steps[0]!,
      key: 'case|same|0',
      kind: 'step',
      name: 'Unchanged step',
      sequence: {status: 'sequence-unchanged', current: 'same', baseline: 'same'},
    },
  ],
};

const runAxis = {sortValue: (summary: RunSummary) => summary.startedAt, label: (summary: RunSummary) => `run at ${summary.startedAt}`, inlineAssets: false};

/**
 * Parse the data embedded into the report
 *
 * @param html visual report
 */
function embeddedData(html: string): unknown {
  return JSON.parse(/<script id="comparisonData" type="application\/json">(.*?)<\/script>/s.exec(html)?.[1] ?? 'null');
}

/**
 * Section of the report that lists the changed event sequences, empty without one
 *
 * @param html visual report
 */
function sequenceSection(html: string): string {
  return /<section aria-labelledby="sequenceChanges">.*?<\/section>/s.exec(html)?.[0] ?? '';
}

describe('Comparison template', () => {
  it('should escape a test name that closes the script of the embedded data', () => {
    const html = renderComparisonHtml(report, [run('run-2', 2000, 20)], runAxis);

    expect(html).not.toContain('</script><script>alert(1)');
    expect(html).toContain(String.raw`\u003C/script>\u003Cscript>alert(1)\u003C/script>\u2028`);
    expect(embeddedData(html)).toMatchObject({steps: [{key: 'case', name: hostileName}]});
  });

  it('should escape the conditions as html', () => {
    const html = renderComparisonHtml(report, [], runAxis);

    expect(html).toContain('Measured under: &lt;b&gt;&quot;cpu 4x&quot;&lt;/b&gt; &amp; &#039;slow 3g&#039;.');
    expect(renderComparisonHtml({...report, conditions: undefined}, [], runAxis)).not.toContain('Measured under');
  });

  it('should embed the runs in the order and with the labels of the axis', () => {
    const html = renderComparisonHtml(report, [run('run-2', 2000, 20), run('run-1', 1000, 10)], runAxis);

    expect(embeddedData(html)).toMatchObject({
      currentRunId: 'run-2',
      runs: [{id: 'run-1', label: 'run at 1000'}, {id: 'run-2', label: 'run at 2000'}],
      metrics: [{name: 'entityDuration', label: 'Duration', unit: 'ms'}],
      bandPercentile: 0.05,
      values: {
        case: {
          entityDuration: [
            {
              median: 10, lower: 10, upper: 10, observations: 1,
            },
            {
              median: 20, lower: 20, upper: 20, observations: 1,
            },
          ],
        },
      },
    });
  });

  it('should list the first divergence of every changed sequence escaped as html', () => {
    const html = renderComparisonHtml(changedReport, [], runAxis);
    const section = sequenceSection(html);

    expect(section).toContain('<h2 id="sequenceChanges">Sequence changes</h2>');
    expect(section).toContain('#2: baseline request GET / -&gt; current console &lt;img src=x onerror=alert(1)&gt;');
    expect(section).toContain('Open &amp; close</strong>: signature &lt;current&gt; differs from the baseline &lt;baseline&gt;, the event log files could not be compared');
    expect(section).not.toContain('Unchanged step');
    expect(html).not.toContain(hostileEvent);
  });

  it('should leave out the sequence section without a changed sequence', () => {
    const unchanged = {...changedReport, steps: changedReport.steps.slice(2)};

    expect(renderComparisonHtml(unchanged, [], runAxis)).not.toContain('Sequence changes');
    expect(renderComparisonHtml(report, [], runAxis)).not.toContain('Sequence changes');
  });

  it('should load Chart.js from the CDN only without inlined assets', () => {
    expect(renderComparisonHtml(report, [], runAxis)).toMatch(/cdn\.jsdelivr\.net\/npm\/chart\.js@/);
    expect(renderComparisonHtml(report, [], {...runAxis, inlineAssets: true})).not.toMatch(/<script src="https:\/\/cdn\.jsdelivr\.net/);
  });
});
