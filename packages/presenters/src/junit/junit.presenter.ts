import path from 'node:path';
import {
  type BudgetViolation,
  type PresenterWriter,
  type ResultAccumulator,
} from '@test-metrics/core';
import {
  defaultSummaryMetrics,
  SummaryRows,
} from '../helpers/performance/summary-rows';
import {
  buildJunitCases,
} from '../helpers/performance/junit-cases';
import {
  ReportFile,
} from '../helpers/platform/report-file';
import {
  renderJunit,
} from './junit.template';
import {
  defaultJunitTitle,
  defaultViolationsAs,
} from './junit.consts';
import {
  type JunitPresenterOptions,
} from './junit.interfaces';

/**
 * Presenter that writes a JUnit XML report of the tests, steps and budget violations, e.g. for the test reports of GitLab
 */
export class JunitPresenter implements PresenterWriter {
  /**
   * Merged measurements per test and step
   */
  private readonly rows = new SummaryRows();

  /**
   * Budget violations of the run, none without budgets
   */
  private violations: BudgetViolation[] = [];

  private readonly file: ReportFile;

  constructor(private readonly options: JunitPresenterOptions) {
    this.file = new ReportFile({
      filePath: path.join(options.outputDir, options.outputFile),
      description: 'JUnit report',
      render: () => this.render(),
      createDirectory: true,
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
   * XML of the tests, steps and budget violations
   */
  private render(): string {
    const cases = buildJunitCases({
      rows: this.rows.ordered(),
      violations: this.violations,
      metrics: this.options.metrics ?? defaultSummaryMetrics,
      violationsAs: this.options.violationsAs ?? defaultViolationsAs,
    });
    return renderJunit({title: this.options.title ?? defaultJunitTitle, cases});
  }
}
