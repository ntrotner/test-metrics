import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import {
  type BudgetSkip,
  type BudgetViolation,
  type PresenterWriter,
  type ResultAccumulator,
  type TargetMetric,
  testCaseParent,
  formatBudgetSkip,
  formatBudgetViolation,
  Logger,
  percent,
} from '@test-metrics/core';
import {
  formatMetricValue,
} from '../helpers/performance/format-metric-value';
import {
  describeSequenceChange,
} from '../helpers/performance/compare-event-log';
import {
  type ComparisonReport,
  type StepComparison,
} from '../comparison/comparison.interfaces';
import {
  type MarkdownSummaryPresenterOptions,
  type SummaryRow,
} from './markdown-summary.interfaces';
import {
  shortCommitLength,
} from './markdown-summary.consts';

/**
 * Column labels of well known metrics
 */
/* eslint-disable @typescript-eslint/naming-convention -- the keys are metric names, CDP names its own in PascalCase (JSHeapUsedSize) */
const metricLabels: Record<string, string> = {
  largestContentfulPaint: 'LCP',
  firstContentfulPaint: 'FCP',
  cumulativeLayoutShift: 'CLS',
  interactionToNextPaint: 'INP',
  totalBlockingTime: 'TBT',
  JSHeapUsedSize: 'JS heap',
  totalNetworkTransferSize: 'Transfer',
  totalNetworkRequests: 'Requests',
  cpuProfileActiveTime: 'CPU active',
  timeToFirstByte: 'TTFB',
};
/* eslint-enable @typescript-eslint/naming-convention -- end of the metric names */

/**
 * Icon and label of a verdict of the comparison presenter
 */
const verdicts: Record<StepComparison['status'], string> = {
  regressed: '🔴 regressed',
  improved: '🟢 improved',
  mixed: '🟡 mixed',
  unchanged: '⚪ unchanged',
  noisy: '⚪ noisy',
  new: '🆕 new',
  missing: '❔ missing',
};

/**
 * Text that is safe in a markdown table cell
 *
 * @param text any text, which may contain pipes and line breaks
 */
function cell(text: string): string {
  return text.replaceAll('\\', '\\\\').replaceAll('|', String.raw`\|`).replaceAll(/\r?\n/g, ' ');
}

/**
 * Presenter that writes a markdown summary, e.g. for a pull request comment or the GitHub Actions job summary
 */
export class MarkdownSummaryPresenter implements PresenterWriter {
  /**
   * Merged measurements per test and step
   */
  private readonly rows = new Map<string, SummaryRow>();

  /**
   * Budget violations of the run, if budgets are configured
   */
  private violations: BudgetViolation[] | undefined;

  /**
   * Relative budget rules, or their tests and steps, skipped for lack of a baseline
   */
  private skipped: BudgetSkip[] = [];

  private readonly filePath: string;

  /**
   * Result of closing, to write the summary only once
   */
  private closing: Promise<boolean> | undefined;

  constructor(private readonly options: MarkdownSummaryPresenterOptions) {
    this.filePath = path.join(options.outputDir, options.outputFile);
  }

  /**
   * @inheritdoc
   */
  public async write(content: ResultAccumulator): Promise<boolean> {
    for (const [caseId, steps] of Object.entries(content)) {
      for (const [stepId, performance] of Object.entries(steps)) {
        const key = `${caseId}|${stepId}`;
        const row = this.rows.get(key) ?? {
          caseId, stepId, name: performance.name, isTest: stepId === testCaseParent, start: performance.startMeasurement, end: performance.endMeasurement, values: {},
        };
        row.start = Math.min(row.start, performance.startMeasurement);
        row.end = Math.max(row.end, performance.endMeasurement);
        row.metadata ??= performance.metadata;
        row.repeatEachIndex ??= performance.execution?.repeatEachIndex;

        this.collectValues(row, performance.stopMetrics);
        this.rows.set(key, row);
      }
    }

    return true;
  }

  /**
   * @inheritdoc
   */
  public async onBudgetViolations(violations: BudgetViolation[]): Promise<void> {
    this.violations = violations;
  }

  /**
   * @inheritdoc
   */
  public async onBudgetSkipped(skipped: BudgetSkip[]): Promise<void> {
    this.skipped = skipped;
  }

  /**
   * @inheritdoc
   */
  public async close(): Promise<boolean> {
    this.closing ??= this.finish();
    return this.closing;
  }

  /**
   * @inheritdoc
   */
  public async delete(): Promise<boolean> {
    await this.close();
    fs.rmSync(this.filePath, {force: true, maxRetries: 5, retryDelay: 500});
    return true;
  }

  /**
   * Keep the latest stop value of every numeric metric
   *
   * @param row merged test or step
   * @param stopMetrics stop measurements of a chunk
   */
  private collectValues(row: SummaryRow, stopMetrics: TargetMetric[]): void {
    for (const targetMetric of stopMetrics) {
      for (const [metric, value] of Object.entries(targetMetric.metric)) {
        // Pages describe the test better than workers or frames
        if (typeof value === 'number' && (targetMetric.type === 'page' || !(metric in row.values))) {
          row.values[metric] = value;
        }
      }
    }
  }

  /**
   * Render the summary and write it
   */
  private async finish(): Promise<boolean> {
    try {
      const report = await this.options.comparison?.getReport();
      const markdown = this.render(report);
      await fs.promises.writeFile(this.filePath, markdown);

      const stepSummary = process.env['GITHUB_STEP_SUMMARY'];
      if (stepSummary && (this.options.githubStepSummary ?? true)) {
        await fs.promises.appendFile(stepSummary, `${markdown}\n`);
      }

      return true;
    } catch (error) {
      Logger.error(`Failed to write markdown summary: ${String(error)}`);
      return false;
    }
  }

  /**
   * Render tests and steps as a table, followed by the budget violations and skipped budget rules
   *
   * @param report comparison of the run
   */
  private render(report: ComparisonReport | undefined): string {
    const metrics = this.options.metrics ?? ['largestContentfulPaint', 'totalBlockingTime', 'JSHeapUsedSize', 'totalNetworkTransferSize'];
    const rows = this.orderedRows();
    const verdictOf = new Map(report?.steps.map(step => [step.key, step]) ?? []);

    const header = ['Test / step', 'Duration', ...metrics.map(metric => metricLabels[metric] ?? metric), ...(report ? ['Verdict'] : [])];
    const lines = [
      `## ${this.options.title ?? 'Performance report'}`,
      '',
      this.renderHighlights(rows, report),
      '',
    ];

    if (report) {
      lines.push(`> ${cell(report.message)}`, '');
    }

    // Text columns left, numbers right
    const alignment = header.map((_, index) => index === 0 || (report && index === header.length - 1) ? '---' : '---:');
    lines.push(`| ${header.join(' | ')} |`, `|${alignment.join('|')}|`);
    for (const {row, key, repeat} of rows) {
      const verdict = report ? [this.describeVerdict(verdictOf.get(key))] : [];
      lines.push(`| ${[...this.renderRow(row, metrics, repeat), ...verdict].join(' | ')} |`);
    }

    lines.push(...this.renderSequenceChanges(report), ...this.renderBudgets());
    return `${lines.join('\n')}\n`;
  }

  /**
   * Counts of the steps, verdicts and budget results, and the commit of the run, in one line
   *
   * @param rows ordered tests and steps
   * @param report comparison of the run
   */
  private renderHighlights(rows: Array<{row: SummaryRow}>, report: ComparisonReport | undefined): string {
    const highlights = [`${rows.filter(({row}) => !row.isTest).length} step(s)`];
    if (report && report.status !== 'invalid-current-run') {
      const count = (status: StepComparison['status']) => report.steps.filter(step => step.kind === 'step' && step.status === status).length;
      highlights.push(`${count('regressed')} regressed`, `${count('improved')} improved`, `${count('mixed')} mixed`);
    }

    if (this.violations) {
      highlights.push(`${this.violations.length} budget violation(s)`);
    }

    if (this.skipped.length > 0) {
      highlights.push(`${this.skipped.length} budget rule(s) skipped`);
    }

    const metadata = rows.find(({row}) => row.metadata)?.row.metadata;
    if (metadata?.['commit']) {
      highlights.push(`commit \`${metadata['commit'].slice(0, shortCommitLength)}\``);
    }

    return highlights.join(' · ');
  }

  /**
   * Name, duration and metric values of a test or step as table cells
   *
   * @param row merged test or step
   * @param metrics metrics of the columns
   * @param repeat repeat index of the test, if it was repeated
   */
  private renderRow(row: SummaryRow, metrics: string[], repeat: number | undefined): string[] {
    const testName = repeat === undefined ? row.name.replace(/^ > /, '') : `${row.name.replace(/^ > /, '')} (repeat ${repeat + 1})`;
    const name = row.isTest ? `**${cell(testName)}**` : cell(row.name);
    const values = metrics.map(metric => formatMetricValue(metric, row.values[metric]));
    return [name, formatMetricValue('entityDuration', row.end - row.start), ...values];
  }

  /**
   * First divergent event of every test or step whose event sequence changed, only if there are any
   *
   * @param report comparison of the run
   */
  private renderSequenceChanges(report: ComparisonReport | undefined): string[] {
    const changes = report?.steps.flatMap(step => step.sequence?.status === 'sequence-changed'
      ? [`- ${cell(step.name)}: ${cell(describeSequenceChange(step.sequence))}`]
      : []) ?? [];
    return changes.length > 0 ? ['', '### Sequence changes', '', ...changes] : [];
  }

  /**
   * Budget violations and skipped budget rules, each only if there are any
   */
  private renderBudgets(): string[] {
    const lines: string[] = [];
    if (this.violations && this.violations.length > 0) {
      lines.push('', '### Budget violations', '', ...this.violations.map(violation => `- ${cell(formatBudgetViolation(violation).replace(/^Budget violation: /, ''))}`));
    }

    if (this.skipped.length > 0) {
      lines.push('', '### Skipped budget rules', '', ...this.skipped.map(skip => `- ${cell(formatBudgetSkip(skip).replace(/^Budget rule skipped: /, ''))}`));
    }

    return lines;
  }

  /**
   * Verdict of a test or step and its most severe change, marked when its event sequence changed
   *
   * @param step comparison of the test or step
   */
  private describeVerdict(step: StepComparison | undefined): string {
    if (!step) {
      return '–';
    }

    const [change] = step.changes;
    const detail = change?.relativeChange === undefined
      ? ''
      : ` (${change.relativeChange > 0 ? '+' : ''}${Math.round(change.relativeChange * percent)} % ${metricLabels[change.metric] ?? change.metric})`;
    const sequence = step.sequence?.status === 'sequence-changed' ? ' ⚠ sequence changed' : '';
    return `${verdicts[step.status]}${cell(detail)}${sequence}`;
  }

  /**
   * Tests with their steps in order of execution, keyed like the entities of the comparison presenter.
   * The comparison merges the repeats of a test into its first repeat, so every repeat refers to that one.
   */
  private orderedRows(): Array<{row: SummaryRow; key: string; repeat?: number | undefined}> {
    const occurrences = new Map<string, number>();
    const rows = [...this.rows.values()].toSorted((a, b) => a.start - b.start);
    const repeats = this.repeatsOf(rows);
    const keyed = rows.map(row => {
      const occurrenceKey = `${row.caseId}|${row.name}`;
      const occurrence = occurrences.get(occurrenceKey) ?? 0;
      occurrences.set(occurrenceKey, occurrence + 1);
      const repeat = repeats.get(row.caseId);
      const caseKey = repeat?.firstCaseId ?? row.caseId;
      return {row, key: row.isTest ? caseKey : `${caseKey}|${row.name}|${occurrence}`, repeat: repeat?.index};
    });

    // Group the steps below their test, tests in order of their start
    const tests = keyed.filter(({row}) => row.isTest);
    const orphans = keyed.filter(({row}) => !row.isTest && !tests.some(test => test.row.caseId === row.caseId));
    return [
      ...tests.flatMap(test => [test, ...keyed.filter(({row}) => !row.isTest && row.caseId === test.row.caseId)]),
      ...orphans,
    ];
  }

  /**
   * Repeat index and first repeat of every test that ran more than once with `repeatEach`
   *
   * @param rows merged tests and steps
   */
  private repeatsOf(rows: SummaryRow[]): Map<string, {index: number; firstCaseId: string}> {
    const testsByName = new Map<string, SummaryRow[]>();
    for (const row of rows) {
      if (row.isTest && row.repeatEachIndex !== undefined) {
        testsByName.set(row.name, [...(testsByName.get(row.name) ?? []), row]);
      }
    }

    const repeats = new Map<string, {index: number; firstCaseId: string}>();
    for (const tests of testsByName.values()) {
      if (tests.length < 2) {
        continue;
      }

      const [first] = [...tests].toSorted((a, b) => (a.repeatEachIndex ?? 0) - (b.repeatEachIndex ?? 0));
      if (first === undefined) {
        continue;
      }

      for (const test of tests) {
        repeats.set(test.caseId, {index: test.repeatEachIndex ?? 0, firstCaseId: first.caseId});
      }
    }

    return repeats;
  }
}
