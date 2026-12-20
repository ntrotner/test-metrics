import fs from 'node:fs';
import {
  type PresenterWriter,
  type ResultAccumulator,
  Logger,
} from '@test-metrics/core';
import {
  type OtlpExportMetricsServiceRequest,
  type OtlpPresenterOptions,
  type OtlpRow,
} from './otlp.interfaces';
import {
  addChunk,
} from './otlp-rows';
import {
  buildExportRequest,
} from './otlp-payload';

/**
 * Export the final metric values of every test and step as OTLP gauges on close, to a collector, a file or both
 */
export class OtlpPresenter implements PresenterWriter {
  /**
   * Final measurements per test and step
   */
  private readonly rows = new Map<string, OtlpRow>();

  /**
   * Status whether writer is usable
   */
  private isClosed = false;

  /**
   * Status whether the output was discarded
   */
  private isDeleted = false;

  /**
   * Status whether the file was created by this presenter
   */
  private isWritten = false;

  /**
   * Result of closing, to export only once
   */
  private closing: Promise<boolean> | undefined;

  constructor(private readonly options: OtlpPresenterOptions) {
    if (options.endpoint === undefined && options.file === undefined) {
      Logger.error('OTLP presenter has neither an endpoint nor a file, nothing will be exported');
    }
  }

  /**
   * Collect the final metrics of a chunk
   *
   * @param content
   */
  public async write(content: ResultAccumulator): Promise<boolean> {
    if (this.isClosed) {
      return false;
    }

    try {
      addChunk(this.rows, content);
      return true;
    } catch (error) {
      Logger.error(`OTLP presenter could not collect a chunk: ${describeError(error)}`);
      return false;
    }
  }

  /**
   * Export the collected metrics
   */
  public async close(): Promise<boolean> {
    this.isClosed = true;
    this.closing ??= this.flush();
    return this.closing;
  }

  /**
   * Discard the metrics and delete the file if it was written. Metrics already sent to the endpoint stay there.
   */
  public async delete(): Promise<boolean> {
    this.isClosed = true;
    this.isDeleted = true;
    this.rows.clear();
    await this.closing;

    if (!this.isWritten || this.options.file === undefined) {
      return true;
    }

    try {
      fs.rmSync(this.options.file, {force: true, maxRetries: 5, retryDelay: 500});
      this.isWritten = false;
      return true;
    } catch (error) {
      Logger.error(`OTLP presenter could not delete the file: ${describeError(error)}`);
      return false;
    }
  }

  /**
   * Export to every configured output, each independent of the others
   */
  private async flush(): Promise<boolean> {
    if (this.isDeleted) {
      return true;
    }

    if (this.options.endpoint === undefined && this.options.file === undefined) {
      return false;
    }

    try {
      const request = buildExportRequest([...this.rows.values()], this.options);
      const results = await Promise.all([this.writeFile(request), this.post(request)]);
      return results.every(Boolean);
    } catch (error) {
      Logger.error(`OTLP presenter could not build the export: ${describeError(error)}`);
      return false;
    }
  }

  /**
   * Write the request to the file, if one is configured
   *
   * @param request OTLP request of the collected metrics
   */
  private async writeFile(request: OtlpExportMetricsServiceRequest): Promise<boolean> {
    if (this.options.file === undefined) {
      return true;
    }

    try {
      await fs.promises.writeFile(this.options.file, JSON.stringify(request));
      this.isWritten = true;
      return true;
    } catch (error) {
      Logger.error(`OTLP presenter could not write the file: ${describeError(error)}`);
      return false;
    }
  }

  /**
   * Send the request to the endpoint, if one is configured
   *
   * @param _request OTLP request of the collected metrics
   */
  private async post(_request: OtlpExportMetricsServiceRequest): Promise<boolean> {
    if (this.options.endpoint === undefined) {
      return true;
    }

    Logger.error('OTLP presenter cannot send to an endpoint yet');
    return false;
  }
}

/**
 * Name and code of an error, without its message that may contain paths or credentials
 *
 * @param error thrown value
 */
function describeError(error: unknown): string {
  if (!(error instanceof Error)) {
    return 'unknown error';
  }

  const code = 'code' in error && typeof error.code === 'string' ? ` ${error.code}` : '';
  return `${error.name}${code}`;
}
