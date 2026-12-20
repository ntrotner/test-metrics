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
  defaultTimeoutMs,
  metricsPath,
} from './otlp.consts';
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
      const body = JSON.stringify(request);
      const results = await Promise.all([this.writeFile(body), this.post(request, body)]);
      return results.every(Boolean);
    } catch (error) {
      Logger.error(`OTLP presenter could not build the export: ${describeError(error)}`);
      return false;
    }
  }

  /**
   * Write the request to the file, if one is configured
   *
   * @param body OTLP request of the collected metrics as JSON
   */
  private async writeFile(body: string): Promise<boolean> {
    if (this.options.file === undefined) {
      return true;
    }

    try {
      await fs.promises.writeFile(this.options.file, body);
      this.isWritten = true;
      return true;
    } catch (error) {
      Logger.error(`OTLP presenter could not write the file: ${describeError(error)}`);
      return false;
    }
  }

  /**
   * Send the request to the endpoint, if one is configured and there are data points. One attempt, no retry.
   *
   * @param request OTLP request of the collected metrics
   * @param body the request as JSON
   */
  private async post(request: OtlpExportMetricsServiceRequest, body: string): Promise<boolean> {
    if (this.options.endpoint === undefined || !hasDataPoints(request)) {
      return true;
    }

    const url = metricsUrl(this.options.endpoint);
    if (url === undefined) {
      Logger.error('OTLP presenter has an invalid endpoint');
      return false;
    }

    const target = `${url.origin}${url.pathname}`;
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: requestHeaders(this.options.headers),
        body,
        signal: AbortSignal.timeout(this.options.timeoutMs ?? defaultTimeoutMs),
        redirect: 'error',
      });
      await discardBody(response);
      if (!response.ok) {
        Logger.error(`OTLP presenter could not send to ${target}: status ${response.status}`);
        return false;
      }

      return true;
    } catch (error) {
      Logger.error(`OTLP presenter could not send to ${target}: ${describeError(error)}`);
      return false;
    }
  }
}

/**
 * Release the connection of a response whose body is not read
 *
 * @param response response of the collector
 */
async function discardBody(response: Response): Promise<void> {
  try {
    await response.body?.cancel();
  } catch {
    // The body was already released
  }
}

/**
 * Whether the request has a data point to send
 *
 * @param request OTLP request of the collected metrics
 */
function hasDataPoints(request: OtlpExportMetricsServiceRequest): boolean {
  return request.resourceMetrics.some(resource => resource.scopeMetrics.some(scope => scope.metrics.length > 0));
}

/**
 * URL of the metrics service, with `/v1/metrics` appended to the path unless present, undefined if invalid
 *
 * @param endpoint URL of the collector
 */
function metricsUrl(endpoint: string): URL | undefined {
  if (!URL.canParse(endpoint)) {
    return undefined;
  }

  const url = new URL(endpoint);
  const pathname = url.pathname.replace(/\/+$/, '');
  url.pathname = pathname.endsWith(metricsPath) ? pathname : `${pathname}${metricsPath}`;

  return url;
}

/**
 * Headers of the user with the JSON content type, which replaces any content type of the user
 *
 * @param headers headers of the user
 */
function requestHeaders(headers: Record<string, string> = {}): Record<string, string> {
  const userHeaders = Object.entries(headers).filter(([name]) => name.toLowerCase() !== 'content-type');
  return {...Object.fromEntries(userHeaders), 'Content-Type': 'application/json'};
}

/**
 * Code of an error, such as `ECONNREFUSED`, if it has one
 *
 * @param error thrown value
 */
function errorCode(error: unknown): string | undefined {
  return error instanceof Error && 'code' in error && typeof error.code === 'string' ? error.code : undefined;
}

/**
 * Name and code of an error or its cause, without its message that may contain paths or credentials
 *
 * @param error thrown value
 */
function describeError(error: unknown): string {
  if (!(error instanceof Error)) {
    return 'unknown error';
  }

  const code = errorCode(error) ?? errorCode(error.cause);
  return code === undefined ? error.name : `${error.name} ${code}`;
}
