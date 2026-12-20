import type {
  APIRequestContext,
  APIResponse,
  BrowserContext,
  Request,
} from '@playwright/test';
import {
  type RecordedRequest,
} from '@test-metrics/core';
import {
  isApiMethod,
} from './collector.guards';
import {
  type TimedApiResponse,
} from './collector.interfaces';

/**
 * Records the requests of the pages of a context and of the API request context of a test
 */
export class RequestCollector {
  public readonly requests: RecordedRequest[] = [];

  /**
   * Record the finished and failed requests of every page of the context
   *
   * @param context browser context of the test
   */
  public observeContext(context: BrowserContext): void {
    context.on('requestfinished', request => {
      void this.recordPageRequest(request, false);
    });
    context.on('requestfailed', request => {
      void this.recordPageRequest(request, true);
    });
  }

  /**
   * Record every request sent with the API request context
   *
   * @param request API request context of the test
   * @returns the same API request context, which records its requests
   */
  public wrapApiRequest(request: APIRequestContext): APIRequestContext {
    return new Proxy(request, {
      get: (target, property, receiver) => {
        const value: unknown = Reflect.get(target, property, receiver);
        if (!isApiMethod(property) || typeof value !== 'function') {
          return value;
        }

        return async (url: string, options?: {method?: string}) => this.recordApiRequest(
          property === 'fetch' ? (options?.method ?? 'GET').toUpperCase() : property.toUpperCase(),
          url,
          async () => target[property](url, options),
        );
      },
    });
  }

  /**
   * Record a request of a page from its timing
   *
   * @param request finished or failed request
   * @param failed whether the request failed
   */
  private async recordPageRequest(request: Request, failed: boolean): Promise<void> {
    const timing = request.timing();
    let status = 0;
    if (!failed) {
      try {
        const response = await request.response();
        status = response?.status() ?? 0;
      } catch {
        // The page closed before the response arrived, the request keeps status 0
      }
    }

    const end = timing.responseEnd >= 0 ? timing.responseEnd : Date.now() - timing.startTime;
    this.requests.push({
      url: request.url(),
      method: request.method(),
      status,
      resourceType: request.resourceType(),
      startTime: timing.startTime,
      duration: Math.max(0, end),
      timeToFirstByte: timing.responseStart >= 0 && timing.requestStart >= 0 ? timing.responseStart - timing.requestStart : undefined,
      failed,
      api: false,
    });
  }

  /**
   * Send and record a request of the API request context
   *
   * @param method HTTP method
   * @param url address the request goes to
   * @param send performs the request with Playwright
   */
  private async recordApiRequest(method: string, url: string, send: () => Promise<APIResponse>): Promise<APIResponse> {
    const startTime = Date.now();
    const record = (status: number, failed: boolean, response?: TimedApiResponse) => {
      const timing = response?.timing?.();
      this.requests.push({
        url: response?.url() ?? url,
        method,
        status,
        resourceType: 'api',
        startTime,
        duration: timing && timing.responseEnd >= 0 ? timing.responseEnd : Date.now() - startTime,
        timeToFirstByte: timing && timing.responseStart >= 0 && timing.requestStart >= 0 ? timing.responseStart - timing.requestStart : undefined,
        failed,
        api: true,
      });
    };

    try {
      const response: TimedApiResponse = await send();
      record(response.status(), false, response);
      return response;
    } catch (error) {
      record(0, true);
      throw error;
    }
  }
}
