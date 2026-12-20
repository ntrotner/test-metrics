import {
  type SupportedBrowsers,
  type HookOrder,
  type TargetMetric,
  type AppliedConditions,
  Logger,
} from '@test-metrics/core';
import {
  ChromiumClient,
} from '../browsers/chromium';
import {
  type BrowserClient,
} from '../browsers/browser.interfaces';
import {
  type FirefoxBidiOptions,
  FirefoxClient,
} from '../browsers/firefox';
import {
  WebkitClient,
} from '../browsers/webkit';
import {
  type ProjectSettings,
} from '../types/clients.interfaces';
import {
  type BrowserMetricObserver,
} from '../types/observers.interfaces';

/**
 * Connects to the browser of a project and measures the configured observers on it through its browser client
 */
export class MetricsEngine {
  /**
   * Client reference to the browser
   */
  private browser: BrowserClient | undefined;

  /**
   * Options for connection to the browser
   */
  private browserOptions: ProjectSettings = {};

  /**
   * @param firefox where the Firefox client finds the WebDriver BiDi endpoint, and how it connects to it
   */
  constructor(private readonly firefox: FirefoxBidiOptions = {}) {}

  /**
   * Starts client
   *
   * @param browser which client to setup
   * @param options project settings of playwright, e.g. launch options
   * @param conditions throttling to apply to every target
   */
  public async setupBrowser(browser: string, options: ProjectSettings, conditions?: AppliedConditions): Promise<boolean> {
    this.browserOptions = options;

    switch (browser) {
      case 'chromium': {
        this.browser = new ChromiumClient(this.browserOptions, conditions);
        break;
      }

      case 'firefox': {
        this.browser = new FirefoxClient(this.firefox);
        break;
      }

      case 'webkit': {
        this.browser = new WebkitClient();
        break;
      }

      default: {
        this.browser = undefined;
        return false;
      }
    }

    await this.browser.connect();
    return true;
  }

  /**
   * Use an already connected client, e.g. on CDP sessions opened by Playwright
   *
   * @param client connected browser client
   */
  public useBrowser(client: BrowserClient): void {
    this.browser = client;
  }

  /**
   * Shutdown client
   */
  public destroy(): void {
    this.browser?.destroy();
    this.browser = undefined;
  }

  /**
   * Get current running client
   */
  public getBrowser(): SupportedBrowsers | undefined {
    return this.browser?.getBrowserName();
  }

  /**
   * Dispatches metric fetch from browser and return metric
   *
   * @param metric which metric to measure
   * @param hookOrder step to run
   */
  public async getMetric(metric: BrowserMetricObserver, hookOrder: HookOrder): Promise<TargetMetric[] | undefined> {
    try {
      return await this.browser?.getMetric(metric, hookOrder);
    } catch (error) {
      Logger.warning(`Failed to fetch metric ${metric.name}`, String(error));
    }

    return undefined;
  }
}
