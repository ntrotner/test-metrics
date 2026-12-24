import {
  once,
} from 'node:events';
import path from 'node:path';
import fs, {
  type WriteStream,
} from 'node:fs';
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
    const fileStream = this.openFile();
    if (!fileStream.write(chunk)) {
      await once(fileStream, 'drain');
    }

    return true;
  }

  /**
   * Finish json stream
   */
  public async close(): Promise<boolean> {
    if (this.fileStream?.writableEnded) {
      return true;
    }

    this.isClosed = true;
    return new Promise(resolve => {
      try {
        const fileStream = this.openFile();
        fileStream.end(this.hasEntries ? ']' : '[]');
        fileStream.once('finish', () => {
          resolve(true);
        });
      } catch (error) {
        Logger.error(String(error));
        resolve(false);
      }
    });
  }

  /**
   * Delete created file
   */
  public async delete(): Promise<boolean> {
    try {
      await this.close();
    } catch {
      return false;
    }

    fs.rmSync(this.filePath, {maxRetries: 5, retryDelay: 500});
    return true;
  }

  /**
   * File writer of the report, which replaces the file of an earlier run when it is opened
   */
  private openFile(): WriteStream {
    this.fileStream ??= fs.createWriteStream(this.filePath, {flags: 'w'});
    return this.fileStream;
  }
}
