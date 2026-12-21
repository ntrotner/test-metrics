import fs from 'node:fs';
import path from 'node:path';
import {
  type BudgetViolation,
  type PresenterWriter,
  type ResultAccumulator,
  Logger,
} from '@test-metrics/core';
import {
  defaultSummaryMetrics,
  SummaryRows,
} from '../helpers/performance/summary-rows';
import {
  buildJunitCases,
} from '../helpers/performance/junit-cases';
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

  private readonly filePath: string;

  /**
   * Result of closing, to write the report only once
   */
  private closing: Promise<boolean> | undefined;

  constructor(private readonly options: JunitPresenterOptions) {
    this.filePath = path.join(options.outputDir, options.outputFile);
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
   * Render the report and write it
   */
  private async finish(): Promise<boolean> {
    try {
      const cases = buildJunitCases({
        rows: this.rows.ordered(),
        violations: this.violations,
        metrics: this.options.metrics ?? defaultSummaryMetrics,
        violationsAs: this.options.violationsAs ?? defaultViolationsAs,
      });
      await fs.promises.mkdir(this.options.outputDir, {recursive: true});
      await fs.promises.writeFile(this.filePath, renderJunit({title: this.options.title ?? defaultJunitTitle, cases}));
      return true;
    } catch (error) {
      Logger.error(`Failed to write JUnit report: ${String(error)}`);
      return false;
    }
  }
}
