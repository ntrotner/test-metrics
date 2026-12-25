import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import {
  type BudgetSkip,
  type BudgetUnchecked,
  type BudgetViolation,
  type PresenterWriter,
  type ResultAccumulator,
  formatBudgetSkip,
  formatBudgetUnchecked,
  formatBudgetViolation,
  percent,
} from '@test-metrics/core';
import {
  formatMetricValue,
} from '../helpers/performance/format-metric-value';
import {
  describeSignatureChange,
} from '../comparison/signature-change.template';
import {
  escapeHtml,
} from '../helpers/platform/escape-html';
import {
  type OrderedSummaryRow,
  type SummaryRow,
  defaultSummaryMetrics,
  repeatLabel,
  SummaryRows,
  testTitle,
} from '../helpers/performance/summary-rows';
import {
  ReportFile,
} from '../helpers/platform/report-file';
import {
  type ComparisonReport,
  type StepComparison,
} from '../comparison/comparison.interfaces';
import {
  type MarkdownSummaryPresenterOptions,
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
  jsUnusedPercent: 'JS unused %',
  cssUnusedPercent: 'CSS unused %',
  jsUnusedBytes: 'JS unused',
  cssUnusedBytes: 'CSS unused',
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
 * Informational verdicts of the signature metrics of the steps, e.g. the store actions and the event log, only if there are any.
 * Action types and events come from the page, so their markup is escaped.
 *
 * @param report comparison of the run
 */
function renderSignatureChanges(report: ComparisonReport | undefined): string[] {
  const verdictLines = report?.steps.flatMap(step => (step.signatureChanges ?? [])
    .map(change => `- ${cell(escapeHtml(`${step.name}: ${describeSignatureChange(change)}`))}`)) ?? [];
  return verdictLines.length > 0 ? ['', '### Sequence changes', '', ...verdictLines] : [];
}

/**
 * Presenter that writes a markdown summary, e.g. for a pull request comment or the GitHub Actions job summary
 */
export class MarkdownSummaryPresenter implements PresenterWriter {
  /**
   * Merged measurements per test and step
   */
  private readonly rows = new SummaryRows();

  /**
   * Budget violations of the run, if budgets are configured
   */
  private violations: BudgetViolation[] | undefined;

  /**
   * Relative budget rules, or their tests and steps, skipped for lack of a baseline
   */
  private skipped: BudgetSkip[] = [];

  /**
   * Budget rules that checked nothing or only part of the executions
   */
  private unchecked: BudgetUnchecked[] = [];

  private readonly file: ReportFile;

  constructor(private readonly options: MarkdownSummaryPresenterOptions) {
    this.file = new ReportFile({
      filePath: path.join(options.outputDir, options.outputFile),
      description: 'markdown summary',
      render: async () => this.render(await this.options.comparison?.getReport()),
      createDirectory: false,
      afterWrite: async markdown => this.appendStepSummary(markdown),
    });
  }

  /**
   * @inheritdoc
   */
  public async write(content: ResultAccumulator): Promise<boolean> {
    this.rows.add(content);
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
  public async onBudgetUnchecked(unchecked: BudgetUnchecked[]): Promise<void> {
    this.unchecked = unchecked;
  }

  /**
   * @inheritdoc
   */
  public async close(): Promise<boolean> {
    return this.file.close();
  }

  /**
   * @inheritdoc
   */
  public async delete(): Promise<boolean> {
    return this.file.delete();
  }

  /**
   * Append the summary to the job summary of GitHub Actions, unless `githubStepSummary` is false
   *
   * @param markdown the written summary
   */
  private async appendStepSummary(markdown: string): Promise<void> {
    const stepSummary = process.env['GITHUB_STEP_SUMMARY'];
    if (stepSummary && (this.options.githubStepSummary ?? true)) {
      await fs.promises.appendFile(stepSummary, `${markdown}\n`);
    }
  }

  /**
   * Render tests and steps as a table, followed by the budget violations, skipped and unchecked budget rules
   *
   * @param report comparison of the run
   */
  private render(report: ComparisonReport | undefined): string {
    const metrics = this.options.metrics ?? defaultSummaryMetrics;
    const rows = this.rows.ordered();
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

    lines.push(...renderSignatureChanges(report), ...this.renderBudgets());
    return `${lines.join('\n')}\n`;
  }

  /**
   * Counts of the steps, verdicts and budget results, and the commit of the run, in one line
   *
   * @param rows ordered tests and steps
   * @param report comparison of the run
   */
  private renderHighlights(rows: OrderedSummaryRow[], report: ComparisonReport | undefined): string {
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

    const uncheckedCount = this.unchecked.filter(({kind}) => kind === 'unchecked').length;
    if (uncheckedCount > 0) {
      highlights.push(`${uncheckedCount} budget rule(s) unchecked`);
    }

    const partlyUncheckedCount = this.unchecked.length - uncheckedCount;
    if (partlyUncheckedCount > 0) {
      highlights.push(`${partlyUncheckedCount} budget rule(s) partly unchecked`);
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
    const testName = repeatLabel(testTitle(row), repeat);
    const name = row.isTest ? `**${cell(testName)}**` : cell(row.name);
    const values = metrics.map(metric => formatMetricValue(metric, row.values[metric]));
    return [name, formatMetricValue('entityDuration', row.end - row.start), ...values];
  }

  /**
   * Budget violations, skipped and unchecked budget rules, each only if there are any
   */
  private renderBudgets(): string[] {
    const lines: string[] = [];
    if (this.violations && this.violations.length > 0) {
      lines.push('', '### Budget violations', '', ...this.violations.map(violation => `- ${cell(formatBudgetViolation(violation).replace(/^Budget violation: /, ''))}`));
    }

    if (this.skipped.length > 0) {
      lines.push('', '### Skipped budget rules', '', ...this.skipped.map(skip => `- ${cell(formatBudgetSkip(skip).replace(/^Budget rule skipped: /, ''))}`));
    }

    if (this.unchecked.length > 0) {
      // Step names may come from the page or test data, so their markup is escaped
      lines.push('', '### Unchecked budget rules', '', ...this.unchecked.map(unchecked => `- ${cell(escapeHtml(formatBudgetUnchecked(unchecked).replace(/^Budget rule /, '')))}`));
    }

    return lines;
  }

  /**
   * Verdict of a test or step and its most severe change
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
    return `${verdicts[step.status]}${cell(detail)}`;
  }
}
