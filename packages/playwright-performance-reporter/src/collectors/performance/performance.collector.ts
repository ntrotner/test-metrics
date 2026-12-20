import type CDP from 'chrome-remote-interface';
import type {
  APIRequestContext,
  BrowserContext,
  Page,
  TestInfo,
} from '@playwright/test';
import {
  isCdpSessionLike,
  ChromiumSessionClient,
  createCdpSessionClient,
  createEvaluateClient,
  createRecordingClient,
  EvaluateClient,
  playwrightTargetType,
  registerRequestSource,
  type Options,
} from '@test-metrics/metrics-engine';
import {
  type PresenterWriter,
  type ResultAccumulator,
  type SupportedBrowsers,
  resolveConditions,
} from '@test-metrics/core';
import {
  PerformanceReporter,
} from '../../reporter/playwright.reporter';
import {
  type ReportedTestCase,
  type ReportedTestResult,
  type ReportedTestStep,
} from '../../types/reporter.interfaces';
import {
  RequestCollector,
} from '../request/request.collector';
import {
  type RunningStep,
} from './performance.interfaces';

/**
 * Measures a single test inside its worker on the CDP sessions of its pages,
 * or through `page.evaluate` in browsers without CDP, e.g. Firefox and WebKit.
 * The measurements are the same chunks the reporter writes in port mode.
 */
export class PerformanceCollector {
  /**
   * Chunks in order of measurement
   */
  private readonly chunks: ResultAccumulator[] = [];

  /**
   * Worker local reporter that runs the observers and creates the chunks
   */
  private readonly reporter: PerformanceReporter;

  /**
   * Browser client on the CDP sessions or the evaluating clients of the pages
   */
  private readonly developmentTools: ChromiumSessionClient;

  /**
   * Running steps, the innermost last
   */
  private readonly steps: RunningStep[] = [];

  /**
   * Pages whose client is being opened
   */
  private readonly pendingPages = new Set<Promise<void>>();

  private pageCounter = 0;

  /**
   * Requests of the pages and the API request context of the test
   */
  private readonly requestCollector = new RequestCollector();

  /**
   * @param options options of the reporter
   * @param testInfo test to measure
   * @param browser browser of the test, only Chromium has CDP sessions and throttling
   */
  constructor(options: Options, private readonly testInfo: TestInfo, private readonly browser: SupportedBrowsers = 'chromium') {
    this.developmentTools = browser === 'chromium'
      ? new ChromiumSessionClient(resolveConditions(options.browsers.chromium?.conditions))
      : new EvaluateClient(browser);

    const collector: PresenterWriter = {
      write: async content => {
        // The reporter reuses objects across chunks, e.g. while sampling
        this.chunks.push(structuredClone(content));
        return true;
      },
      close: async () => true,
      delete: async () => true,
    };

    this.reporter = new PerformanceReporter({
      ...options,
      mode: 'port',
      debuggingPort: undefined,
      // Budgets are evaluated by the reporter of the test runner
      budgets: undefined,
      // `withPerformance` only sees `test.step()`, the reporter of the test runner warns about other categories
      steps: options.steps && {...options.steps, categories: options.steps.categories?.filter(category => category === 'test.step')},
      presenters: [collector],
    });
    this.reporter.useBrowserClient(this.developmentTools);

    // Virtual target for observers of what Playwright records, so they also measure tests without a page
    const recordingClient = createRecordingClient();
    registerRequestSource(recordingClient, this.requestCollector);
    this.developmentTools.addTarget({id: 'playwright', type: playwrightTargetType, url: ''}, recordingClient);
  }

  /**
   * Measure every current and future page of the context
   *
   * @param context browser context of the test
   */
  public observeContext(context: BrowserContext): void {
    this.requestCollector.observeContext(context);
    for (const page of context.pages()) {
      this.trackPage(context, page);
    }

    context.on('page', page => {
      this.trackPage(context, page);
    });
  }

  /**
   * API request context that records its requests
   *
   * @param request API request context of the test
   */
  // fallow-ignore-next-line unused-class-member -- withPerformance calls it on its performanceCollector fixture, typed only by test.extend
  public wrapApiRequest(request: APIRequestContext): APIRequestContext {
    return this.requestCollector.wrapApiRequest(request);
  }

  /**
   * Start of the test
   */
  public async testBegin(): Promise<void> {
    await this.waitForPages();
    await this.reporter.onTestBegin(this.buildTestCase(), this.buildTestResult());
  }

  /**
   * Start of a step, nested in the running steps
   *
   * @param title as passed to `test.step()`
   */
  public async stepBegin(title: string): Promise<void> {
    const parent = this.steps.at(-1);
    const step: RunningStep = {titlePath: [...(parent?.titlePath ?? []), title], startTime: new Date(), parent};
    this.steps.push(step);
    await this.waitForPages();
    await this.reporter.onStepBegin(this.buildTestCase(), this.buildTestResult(), this.buildTestStep(step));
  }

  /**
   * End of the innermost running step
   */
  public async stepEnd(): Promise<void> {
    const step = this.steps.pop();
    if (!step) {
      return;
    }

    await this.reporter.onStepEnd(this.buildTestCase(), this.buildTestResult(), this.buildTestStep(step));
  }

  /**
   * Measure the end of the test and hand out every chunk the reporter wrote for it
   *
   * @returns all measurements of the test
   */
  public async testEnd(): Promise<ResultAccumulator[]> {
    await this.reporter.onTestEnd(this.buildTestCase(), this.buildTestResult());
    return this.chunks;
  }

  /**
   * Open a client for a page and measure it from now on
   *
   * @param context browser context of the page
   * @param page page to measure
   */
  private trackPage(context: BrowserContext, page: Page): void {
    this.pageCounter++;
    const targetId = `page-${this.pageCounter}`;
    const pending = (async () => {
      try {
        const client = await this.openClient(context, page);
        if (client) {
          this.attachPage(targetId, page, client);
        }
      } catch {
        // Page closed before the session was opened
      }
    })();

    this.pendingPages.add(pending);
  }

  /**
   * Client of a page: a throttled CDP session in Chromium, `page.evaluate` in other browsers
   *
   * @param context browser context of the page
   * @param page page to measure
   */
  private async openClient(context: BrowserContext, page: Page): Promise<CDP.Client | undefined> {
    if (this.browser !== 'chromium') {
      return createEvaluateClient(async expression => page.evaluate(expression), this.browser);
    }

    const session: unknown = await context.newCDPSession(page);
    if (!isCdpSessionLike(session)) {
      return undefined;
    }

    const client = createCdpSessionClient(session);
    // Throttle before the page is measured for the first time
    await this.developmentTools.throttlePage(client, page.url());
    return client;
  }

  /**
   * Measure a page on its client and follow its navigations until it closes
   *
   * @param targetId target id the measurements of the page are reported under
   * @param page Playwright page whose navigations update the url of the target
   * @param client CDP session or evaluating client that runs the observers on the page
   */
  private attachPage(targetId: string, page: Page, client: CDP.Client): void {
    this.developmentTools.addTarget({id: targetId, type: 'page', url: page.url()}, client);
    page.on('framenavigated', frame => {
      if (frame === page.mainFrame()) {
        this.developmentTools.updateTarget(targetId, {url: frame.url()});
      }
    });
    page.on('close', async () => {
      await this.developmentTools.destroy(targetId);
    });
  }

  /**
   * Wait until the clients of all known pages are opened
   */
  private async waitForPages(): Promise<void> {
    const pending = [...this.pendingPages];
    await Promise.all(pending);
    for (const page of pending) {
      this.pendingPages.delete(page);
    }
  }

  /**
   * Test as the reporter of the test runner sees it, so names match the port mode
   */
  private buildTestCase(): ReportedTestCase {
    const titlePath = ['', this.testInfo.project.name, ...this.testInfo.titlePath];
    return {
      id: this.testInfo.testId,
      repeatEachIndex: this.testInfo.repeatEachIndex,
      titlePath: () => titlePath,
      parent: {project: () => undefined},
    };
  }

  /**
   * The worker measures a single test at a time, so it's always the first worker of its reporter
   */
  private buildTestResult(): ReportedTestResult {
    return {parallelIndex: 0, retry: this.testInfo.retry, attachments: []};
  }

  /**
   * Step as the reporter of the test runner sees it
   *
   * @param step running step
   */
  private buildTestStep(step: RunningStep): ReportedTestStep {
    return {
      category: 'test.step',
      title: step.titlePath.at(-1) ?? '',
      titlePath: () => step.titlePath,
      startTime: step.startTime,
      parent: step.parent ? this.buildTestStep(step.parent) : undefined,
    };
  }
}
