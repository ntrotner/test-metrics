import type CDP from 'chrome-remote-interface';
import {
  type HookOrder,
  type MetricObserver,
  type SupportedBrowsers,
  type TargetMetric,
  Logger,
} from '@test-metrics/core';
import {
  ChromiumSessionDevelopmentTools,
  createCdpSessionClient,
} from '../chromium/session-client';

/**
 * Client for browsers without CDP, e.g. Firefox and WebKit, which only supports `Runtime.evaluate` by
 * running the expression in the page. Every other command fails, and events are never emitted.
 *
 * @param evaluate runs an expression in the page and returns its value, e.g. `page.evaluate`
 * @param browser name of the browser, for error messages
 */
export function createEvaluateClient(evaluate: (expression: string) => Promise<unknown>, browser: SupportedBrowsers): CDP.Client {
  const send = async (method: string, parameters?: Record<string, unknown>): Promise<unknown> => {
    if (method !== 'Runtime.evaluate') {
      throw new Error(`${method} is not available in ${browser}`);
    }

    try {
      const expression = typeof parameters?.expression === 'string' ? parameters.expression : '';
      const value = await evaluate(expression);
      return {result: {type: typeof value === 'object' && value !== null ? 'object' : typeof value, value}};
    } catch (error: unknown) {
      return {result: {type: 'object', subtype: 'error'}, exceptionDetails: {text: String(error)}};
    }
  };

  return createCdpSessionClient({
    send,
    on() {},
    off() {},
  });
}

/**
 * Client for browsers without CDP, e.g. Firefox and WebKit, on pages whose clients only evaluate.
 * Runs the observers that only evaluate or read the recordings of Playwright.
 */
export class EvaluateDevelopmentTools extends ChromiumSessionDevelopmentTools {
  /**
   * Names of the skipped observers, which were warned about
   */
  private readonly warnedObservers = new Set<string>();

  /**
   * @param browser name of the browser
   */
  constructor(private readonly browser: SupportedBrowsers) {
    super();
  }

  /**
   * Measure observers that only evaluate or read the recordings of Playwright, and mark all others as unsupported on stop
   *
   * @param metric observer to measure
   * @param hookOrder which hook to run
   */
  public override async getMetric(metric: MetricObserver<CDP.Client>, hookOrder: HookOrder): Promise<TargetMetric[]> {
    if (metric.capabilities?.some(capability => capability === 'evaluate' || capability === 'playwright')) {
      return super.getMetric(metric, hookOrder);
    }

    if (!this.warnedObservers.has(metric.name)) {
      this.warnedObservers.add(metric.name);
      Logger.warning(`Observer "${metric.name}" needs the Chrome DevTools Protocol and is not supported in ${this.browser}`);
    }

    if (hookOrder !== 'onStop') {
      return [];
    }

    return this.targetsFor(metric).map(targetId => ({metric: {unsupported: metric.name}, ...this.targets[targetId]}));
  }

  /**
   * @inheritdoc
   */
  public override getBrowserName(): SupportedBrowsers {
    return this.browser;
  }
}
