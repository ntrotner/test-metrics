import path from 'node:path';
import fs, {
  type WriteStream,
} from 'node:fs';
import {
  finished,
} from 'node:stream/promises';
import {
  type PresenterWriter,
  type ResultAccumulator,
  Logger,
} from '@test-metrics/core';
import {
  type JsonChunkPresenterOptions,
} from './json-chunk.interfaces';

/**
 * Write JSON chunks in an array of entries
 */
export class JsonChunkPresenter implements PresenterWriter {
  /**
   * Locator where to store the output
   */
  private readonly filePath: string;

  /**
   * Status whether writer is usable
   */
  private isClosed = false;

  /**
   * File writer, opened by the first write or the close. Playwright evaluates the config, and so the constructor, in
   * every worker process as well: opening the file there would truncate the report the reporter process is writing.
   */
  private fileStream: WriteStream | undefined;

  /**
   * Whether the whole report reached the file, settled once the file writer finished or failed. It never rejects.
   */
  private outcome: Promise<boolean> | undefined;

  /**
   * Whether an entry was written: the first one opens the array, the others are separated by a comma
   */
  private hasEntries = false;

  constructor(options: JsonChunkPresenterOptions) {
    this.filePath = path.join(options.outputDir, options.outputFile);
  }

  /**
   * Create new entry of an object, that is serializable.
   *
   * @param content metrics of the tests and steps measured since the last write
   */
  public async write(content: ResultAccumulator): Promise<boolean> {
    if (this.isClosed) {
      return false;
    }

    let json: string;
    try {
      json = JSON.stringify(content);
    } catch (error) {
      Logger.error(String(error));
      return false;
    }

    const chunk = `${this.hasEntries ? ',' : '['}${json}`;
    this.hasEntries = true;
    const {fileStream} = this.openFile();
    // A failed stream never drains, but it still calls back every write
    return new Promise(resolve => {
      fileStream.write(chunk, error => {
        resolve(!error);
      });
    });
  }

  /**
   * Finish json stream
   *
   * @returns false if the report could not be written, also when it is closed again
   */
  public async close(): Promise<boolean> {
    const {fileStream, outcome} = this.openFile();
    if (!this.isClosed) {
      this.isClosed = true;
      fileStream.end(this.hasEntries ? ']' : '[]');
    }

    return outcome;
  }

  /**
   * Delete created file
   *
   * @returns false if the report could not be written or deleted
   */
  public async delete(): Promise<boolean> {
    const isWritten = await this.close();
    try {
      // A stream that failed to open left no file behind
      fs.rmSync(this.filePath, {force: true, maxRetries: 5, retryDelay: 500});
    } catch (error) {
      Logger.error('Could not delete the JSON chunks', this.filePath, String(error));
      return false;
    }

    return isWritten;
  }

  /**
   * File writer of the report, which replaces the file of an earlier run when it is opened, and its outcome
   */
  private openFile(): {fileStream: WriteStream; outcome: Promise<boolean>} {
    this.fileStream ??= fs.createWriteStream(this.filePath, {flags: 'w'});
    this.outcome ??= this.watch(this.fileStream);
    return {fileStream: this.fileStream, outcome: this.outcome};
  }

  /**
   * Handle the error of the file writer from the start: without a listener it ends the process and every other report
   *
   * @param fileStream file writer that was just opened
   */
  private async watch(fileStream: WriteStream): Promise<boolean> {
    try {
      await finished(fileStream);
      return true;
    } catch (error) {
      Logger.error('Could not write the JSON chunks', this.filePath, String(error));
      return false;
    }
  }
}
