import fs from 'node:fs';
import path from 'node:path';
import {
  Logger,
} from '@test-metrics/core';
import {
  type ReportFileOptions,
} from './report-file.interfaces';
import {
  removeMaxRetries,
  removeRetryDelay,
} from './report-file.consts';

/**
 * Report file of a presenter that is written once on close, however often it is closed, and removed on delete
 */
export class ReportFile {
  /**
   * Result of the first close, shared by every later one
   */
  private closing: Promise<boolean> | undefined;

  constructor(private readonly options: ReportFileOptions) {}

  /**
   * Render and write the report on the first call
   *
   * @returns false if the report could not be written, which is logged
   */
  public async close(): Promise<boolean> {
    this.closing ??= this.finish();
    return this.closing;
  }

  /**
   * Close, so a pending write cannot recreate the report, then remove it
   */
  public async delete(): Promise<boolean> {
    await this.close();
    fs.rmSync(this.options.filePath, {force: true, maxRetries: removeMaxRetries, retryDelay: removeRetryDelay});
    return true;
  }

  private async finish(): Promise<boolean> {
    try {
      const text = await this.options.render();
      if (this.options.createDirectory) {
        await fs.promises.mkdir(path.dirname(this.options.filePath), {recursive: true});
      }

      await fs.promises.writeFile(this.options.filePath, text);
      await this.options.afterWrite?.(text);
      return true;
    } catch (error) {
      Logger.error(`Failed to write ${this.options.description}: ${String(error)}`);
      return false;
    }
  }
}
