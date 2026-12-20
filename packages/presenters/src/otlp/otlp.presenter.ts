import {
  type ResultAccumulator,
  Logger,
} from '@test-metrics/core';
import {
  ExportOncePresenter,
} from '../helpers/platform/export-once';
import {
  addChunk,
} from '../helpers/performance/otlp-rows';
import {
  buildExportRequest,
} from '../helpers/performance/otlp-payload';
import {
  type OtlpExportMetricsServiceRequest,
  type OtlpPresenterOptions,
  type OtlpRow,
} from './otlp.interfaces';
import {
  defaultTimeoutMs,
  metricsPath,
} from './otlp.consts';

/**
 * Export the final metric values of every test and step as OTLP gauges on close, to a collector, a file or both.
 * Delete removes the file, metrics already sent to the endpoint stay there.
 */
export class OtlpPresenter extends ExportOncePresenter {
  /**
   * Final measurements per test and step
   */
  private readonly rows = new Map<string, OtlpRow>();

  constructor(private readonly options: OtlpPresenterOptions) {
    super();
    if (options.endpoint === undefined && options.file === undefined) {
      Logger.error('OTLP presenter has neither an endpoint nor a file, nothing will be exported');
    }
  }

  /**
   * Collect the final metrics of a chunk
   *
   * @param content metrics of the tests and steps measured since the last write
   */
  public async write(content: ResultAccumulator): Promise<boolean> {
    if (this.isClosed) {
      return false;
    }

    try {
      addChunk(this.rows, content);
      return true;
    } catch (error) {
      this.logError('could not collect a chunk', error);
      return false;
    }
  }

  /**
   * Export to every configured output, each independent of the others
   */
  protected async flush(): Promise<boolean> {
    if (this.options.endpoint === undefined && this.options.file === undefined) {
      return false;
    }

    try {
      const request = buildExportRequest([...this.rows.values()], this.options);
      const body = JSON.stringify(request);
      const file = this.options.file === undefined ? true : this.writeFile(this.options.file, body);
      const results = await Promise.all([file, this.post(request, body)]);
      return results.every(Boolean);
    } catch (error) {
      this.logError('could not build the export', error);
      return false;
    }
  }

  /**
   * @inheritdoc
   */
  protected discard(): void {
    this.rows.clear();
  }

  /**
   * Log the failure with the name and code of the error, never its message that may contain paths or credentials
   *
   * @param action what failed
   * @param error thrown value
   */
  protected logError(action: string, error: unknown): void {
    Logger.error(`OTLP presenter ${action}: ${describeError(error)}`);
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
      this.logError(`could not send to ${target}`, error);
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
