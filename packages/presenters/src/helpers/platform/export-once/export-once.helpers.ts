import fs from 'node:fs';
import {
  type PresenterWriter,
  type ResultAccumulator,
} from '@test-metrics/core';

/**
 * Presenter that collects chunks and exports them once on close, which delete discards or removes
 */
export abstract class ExportOncePresenter implements PresenterWriter {
  /**
   * Status whether writer is usable
   */
  protected isClosed = false;

  /**
   * Status whether the output was discarded
   */
  private isDeleted = false;

  /**
   * File written by this presenter
   */
  private writtenFile: string | undefined;

  /**
   * Result of closing, to export only once
   */
  private closing: Promise<boolean> | undefined;

  /**
   * Export the collected chunks
   */
  public async close(): Promise<boolean> {
    this.isClosed = true;
    this.closing ??= this.isDeleted ? Promise.resolve(true) : this.flush();
    return this.closing;
  }

  /**
   * Discard the collected chunks and delete the file if it was written
   */
  public async delete(): Promise<boolean> {
    this.isClosed = true;
    this.isDeleted = true;
    this.discard();
    await this.closing;

    if (this.writtenFile === undefined) {
      return true;
    }

    try {
      fs.rmSync(this.writtenFile, {force: true, maxRetries: 5, retryDelay: 500});
      this.writtenFile = undefined;
      return true;
    } catch (error) {
      this.logError('could not delete the file', error);
      return false;
    }
  }

  /**
   * @inheritdoc
   */
  public abstract write(content: ResultAccumulator): Promise<boolean>;

  /**
   * Write the output to a file, which delete removes
   *
   * @param filePath locator of the file
   * @param body content of the file
   */
  protected async writeFile(filePath: string, body: string): Promise<boolean> {
    try {
      await fs.promises.writeFile(filePath, body);
      this.writtenFile = filePath;
      return true;
    } catch (error) {
      this.logError('could not write the file', error);
      return false;
    }
  }

  /**
   * Export the collected chunks, never rejecting
   */
  protected abstract flush(): Promise<boolean>;

  /**
   * Drop the collected chunks
   */
  protected abstract discard(): void;

  /**
   * Log a failure of the export
   *
   * @param action what failed
   * @param error thrown value
   */
  protected abstract logError(action: string, error: unknown): void;
}
