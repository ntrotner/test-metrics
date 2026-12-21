import path from 'node:path';
import {
  type PresenterWriter,
  type ResultAccumulator,
} from '@test-metrics/core';
import {
  defaultSummaryMetrics,
  SummaryRows,
} from '../helpers/performance/summary-rows';
import {
  ReportFile,
} from '../helpers/platform/report-file';
import {
  renderCsv,
} from './csv.template';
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

  private readonly file: ReportFile;

  constructor(private readonly options: CsvPresenterOptions) {
    this.file = new ReportFile({
      filePath: path.join(options.outputDir, options.outputFile),
      description: 'CSV report',
      render: () => renderCsv({rows: this.rows.ordered(), metrics: this.options.metrics ?? defaultSummaryMetrics}),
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
  public async close(): Promise<boolean> {
    return this.file.close();
  }

  /**
   * @inheritdoc
   */
  public async delete(): Promise<boolean> {
    return this.file.delete();
  }
}
