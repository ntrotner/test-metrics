import fs from 'node:fs';
import path from 'node:path';
import {
  type PresenterWriter,
  type ResultAccumulator,
  Logger,
} from '@test-metrics/core';
import {
  SummaryRows,
} from '../helpers/performance/summary-rows';
import {
  renderCsv,
} from './csv.template';
import {
  defaultCsvMetrics,
} from './csv.consts';
import {
  type CsvPresenterOptions,
} from './csv.interfaces';

/**
 * Presenter that writes the metrics of the tests and steps as CSV, one row per metric, e.g. for spreadsheets or BI tools
 */
export class CsvPresenter implements PresenterWriter {
  /**
   * Merged measurements per test and step
   */
  private readonly rows = new SummaryRows();

  private readonly filePath: string;

  /**
   * Result of closing, to write the file only once
   */
  private closing: Promise<boolean> | undefined;

  constructor(private readonly options: CsvPresenterOptions) {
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
   * Render the CSV and write it
   */
  private async finish(): Promise<boolean> {
    try {
      const csv = renderCsv({rows: this.rows.ordered(), metrics: this.options.metrics ?? defaultCsvMetrics});
      await fs.promises.mkdir(this.options.outputDir, {recursive: true});
      await fs.promises.writeFile(this.filePath, csv);
      return true;
    } catch (error) {
      Logger.error(`Failed to write CSV report: ${String(error)}`);
      return false;
    }
  }
}
