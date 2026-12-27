import type {
  BrowserContext,
  ConsoleMessage,
  Frame,
  Page,
  Request,
  Response,
  WebError,
} from '@playwright/test';
import {
  type CleanRunEntry,
  type CleanRunEntryKind,
  type CustomKind,
  type OptInKind,
} from '../../helpers/performance/clean-run-entry';
import {
  customEntry,
  describeMalformed,
  runCustomCheck,
  type CustomCheck,
} from '../../helpers/performance/custom-check';
import {
  maskMessage,
  maskOrigin,
  maskUrl,
} from '../../helpers/performance/mask';
import {
  abortedError,
  blankUrl,
  chromeErrorPattern,
  chromeNetworkMessage,
  fetchTypes,
  firstErrorStatus,
  httpUrlPattern,
  judgedWatchMessage,
  lateWatchMessage,
  unreadablePlaceholder,
} from './clean-run.consts';
import {
  type PendingGet,
} from './clean-run.interfaces';

/**
 * Records what the pages of the contexts of a test do wrong, popups included. Masks every message on arrival, so it never holds a raw one.
 * The origins that tell an unexpected host stay raw, but are only compared; the entry of one is masked when it is read.
 */
export class CleanRunCollector {
  public requests = 0;
  private isDetached = false;
  private readonly recorded: CleanRunEntry[] = [];
  /**
   * Contexts it records, closed ones included
   */
  private readonly contexts = new Set<BrowserContext>();
  /**
   * Pages of all contexts, closed ones included
   */
  private readonly observedPages = new Set<Page>();
  private readonly baseOrigin: string | undefined;
  /**
   * `fetch` and XHR GETs without a response yet, whose raw URLs are only compared
   */
  private readonly pendingGets = new Map<Request, PendingGet>();
  /**
   * Frames that got the response of a new document, but did not switch to it yet
   */
  private readonly loadingFrames = new Set<Frame>();
  /**
   * Raw origins of the requests over HTTP, empty unless `unexpected-host` is enabled
   */
  private readonly requestedOrigins = new Set<string>();
  /**
   * Raw origins of the documents the main frames of all pages loaded, empty unless `unexpected-host` is enabled
   */
  private readonly documentOrigins = new Set<string>();
  /**
   * Lines about the checks that are broken, which hold nothing of what they threw or reported
   */
  private readonly brokenChecks = new Set<string>();

  /**
   * @param baseURL base URL of the test, whose origin is the app
   * @param extraKinds opt-in kinds to record as well
   * @param checks checks of the user, called for every context it observes
   */
  constructor(baseURL: string | undefined, private readonly extraKinds: ReadonlySet<OptInKind> = new Set(), private readonly checks: readonly CustomCheck[] = []) {
    this.baseOrigin = this.originOf(baseURL);
  }

  /**
   * Number of pages of all contexts so far
   */
  public get pages(): number {
    return this.observedPages.size;
  }

  /**
   * What went wrong so far. The unexpected hosts are judged on every read, as a page may load a document of an origin after the first request to it.
   */
  public get entries(): CleanRunEntry[] {
    const unexpectedHosts = [...this.requestedOrigins]
      .filter(origin => origin !== this.baseOrigin && !this.documentOrigins.has(origin))
      .map((origin): CleanRunEntry => {
        const text = maskOrigin(origin);
        return {kind: 'unexpected-host', text, url: `${text}/`};
      });
    return [...this.recorded, ...unexpectedHosts];
  }

  /**
   * Sorted lines about the checks that are broken, which the test has to fail with. A test could catch an error, so none is thrown.
   */
  public get checkFailures(): readonly string[] {
    return [...this.brokenChecks].toSorted();
  }

  /**
   * Record from now on, until the context closes or the collector detaches; a context it already records stays as it is
   *
   * @param context browser context of the test
   * @throws if the collector is detached
   */
  public observeContext(context: BrowserContext): void {
    if (this.isDetached) {
      throw new Error(judgedWatchMessage);
    }

    if (this.contexts.has(context)) {
      return;
    }

    this.contexts.add(context);
    // A persistent context has a page from the start
    for (const page of context.pages()) {
      this.observePage(page);
    }

    this.setListeners(context, 'on');
    this.runChecks(context);
  }

  /**
   * Record a further context like the one of the test. It has to be new, as what its pages did before is lost.
   *
   * @param context browser context the test created
   * @throws if a page of a context it does not record yet left `about:blank`, or if the collector is detached
   */
  public watchContext(context: BrowserContext): void {
    if (!this.isDetached && !this.contexts.has(context) && context.pages().some(page => page.mainFrame().url() !== blankUrl)) {
      throw new Error(lateWatchMessage);
    }

    this.observeContext(context);
  }

  /**
   * Stop recording and remove every listener it added, also from closed contexts. What it recorded stays readable.
   */
  public detach(): void {
    this.isDetached = true;
    for (const context of this.contexts) {
      this.setListeners(context, 'off');
    }

    for (const page of this.observedPages) {
      page.off('framenavigated', this.onFrameNavigated);
    }
  }

  // Fields instead of methods, as a listener is only removed by the reference it was added with
  private readonly onPage = (page: Page): void => {
    this.observePage(page);
  };

  private readonly onRequest = (request: Request): void => {
    this.requests++;
    if (httpUrlPattern.test(request.url())) {
      this.addOrigin(this.requestedOrigins, request.url());
    }

    this.trackGet(request);
  };

  private readonly onRequestFinished = (request: Request): void => {
    this.pendingGets.delete(request);
  };

  private readonly onResponse = (response: Response): void => {
    this.endPending(response.request());
    if (response.status() >= firstErrorStatus) {
      this.recordRequest('http-error', response.request(), String(response.status()));
    }
  };

  private readonly onRequestFailed = (request: Request): void => {
    const errorText = request.failure()?.errorText ?? '';
    if (errorText === abortedError) {
      this.takeBackDuplicates(request);
    } else {
      this.recordRequest('request-failed', request, chromeErrorPattern.test(errorText) ? errorText : maskMessage(errorText, []));
    }

    this.pendingGets.delete(request);
  };

  private readonly onConsole = (message: ConsoleMessage): void => {
    if (message.type() === 'error' && !this.isPrintedByChrome(message)) {
      this.record('console-error', message.page() ?? undefined, () => message.text());
    }

    // Chrome's own warnings, e.g. about a deprecated API, pass no arguments and differ between its versions
    if (message.type() === 'warning' && message.args().length > 0 && this.extraKinds.has('console-warning')) {
      this.record('console-warning', message.page() ?? undefined, () => message.text());
    }
  };

  private readonly onWebError = (webError: WebError): void => {
    this.record('page-error', webError.page() ?? undefined, () => this.describeError(webError.error()));
  };

  /**
   * Forget the pending GETs of a document that is replaced: Chrome reports no end of them if the origin changes.
   * Without a response before it, the event is a change of the route in the same document.
   *
   * @param frame frame of any page that navigated
   */
  private readonly onFrameNavigated = (frame: Frame): void => {
    this.addOrigin(this.documentOrigins, frame.page().mainFrame().url());
    if (!this.loadingFrames.delete(frame)) {
      return;
    }

    for (const pending of this.pendingGets.keys()) {
      if (this.frameOf(pending) === frame) {
        this.pendingGets.delete(pending);
      }
    }
  };

  /**
   * Add or remove all listeners of a context, in one list so that none is left behind
   *
   * @param context browser context it records
   * @param method whether to add or to remove them
   */
  private setListeners(context: BrowserContext, method: 'on' | 'off'): void {
    context[method]('page', this.onPage);
    context[method]('request', this.onRequest);
    context[method]('requestfinished', this.onRequestFinished);
    context[method]('response', this.onResponse);
    context[method]('requestfailed', this.onRequestFailed);
    context[method]('console', this.onConsole);
    context[method]('weberror', this.onWebError);
  }

  /**
   * Call every check of the user for a context, whether another one is broken or not
   *
   * @param context browser context it records from now on
   */
  private runChecks(context: BrowserContext): void {
    for (const custom of this.checks) {
      const failure = runCustomCheck(custom, context, finding => {
        this.recordFinding(custom.kind, finding);
      });
      if (failure !== undefined) {
        this.brokenChecks.add(failure);
      }
    }
  }

  /**
   * Add the masked entry of a finding. Never throws, as Playwright would print the error of a listener with the finding.
   *
   * @param kind name of the check that reports it
   * @param finding what the check reports, which may be anything
   */
  private recordFinding(kind: CustomKind, finding: unknown): void {
    if (this.isDetached) {
      return;
    }

    try {
      this.recorded.push(customEntry(kind, finding, page => this.appOrigins(page)));
    } catch {
      // The test fails with this line instead of the error, which may hold a secret
      this.brokenChecks.add(describeMalformed(kind));
    }
  }

  /**
   * Chrome's own message about a failed response, which passes no arguments, unlike a call of `console.error`
   *
   * @param message console message of type `error`
   */
  private isPrintedByChrome(message: ConsoleMessage): boolean {
    return message.text().startsWith(chromeNetworkMessage) && message.args().length === 0;
  }

  /**
   * Keep the origin of a URL to tell the unexpected hosts, if they are enabled
   *
   * @param origins origins to add it to
   * @param url raw URL, which may have no origin
   */
  private addOrigin(origins: Set<string>, url: string): void {
    const origin = this.extraKinds.has('unexpected-host') ? this.originOf(url) : undefined;
    if (origin !== undefined) {
      origins.add(origin);
    }
  }

  /**
   * Count a page and follow the documents it loads
   *
   * @param page page of the context
   */
  private observePage(page: Page): void {
    this.observedPages.add(page);
    // A popup may have loaded its document before it is reported
    this.addOrigin(this.documentOrigins, page.mainFrame().url());
    page.on('framenavigated', this.onFrameNavigated);
  }

  /**
   * End a request with its response: its body may still arrive, but the page can already ask again, as polling does
   *
   * @param request request that got a response
   */
  private endPending(request: Request): void {
    this.pendingGets.delete(request);
    const frame = request.isNavigationRequest() ? this.frameOf(request) : undefined;
    if (frame !== undefined) {
      this.loadingFrames.add(frame);
    }
  }

  /**
   * Whether a pending GET is the same as one that starts; the ones of a removed frame may never end
   *
   * @param pending GET without a response
   * @param url raw URL of the one that starts
   * @param page page of the one that starts
   */
  private isSameGet(pending: Request, url: string, page: Page): boolean {
    const frame = this.frameOf(pending);
    return pending.url() === url && frame?.page() === page && !frame.isDetached();
  }

  /**
   * Record a GET the page sends although it already waits for the same one
   *
   * @param request request that starts
   */
  private trackGet(request: Request): void {
    const page = this.frameOf(request)?.page();
    if (page === undefined || request.method() !== 'GET' || !fetchTypes.has(request.resourceType())) {
      return;
    }

    const duplicateOf = new Set([...this.pendingGets.keys()].filter(pending => this.isSameGet(pending, request.url(), page)));
    this.pendingGets.set(request, {
      duplicateOf,
      entry: duplicateOf.size === 0 ? undefined : this.recordRequest('duplicate-get', request),
    });
  }

  /**
   * Take back the entries of GETs that only repeat one the page gave up: Chrome may report the end of that one after
   * the start of its replacement. A navigation gives up all of them, which says nothing about whether they were needed.
   *
   * @param aborted request that was aborted
   */
  private takeBackDuplicates(aborted: Request): void {
    const frame = this.frameOf(aborted);
    if (frame !== undefined && aborted.isNavigationRequest()) {
      // It became a download or got no content, so the document stays
      this.loadingFrames.delete(frame);
    }

    if (!this.pendingGets.has(aborted) || (frame !== undefined && this.loadingFrames.has(frame))) {
      return;
    }

    for (const {duplicateOf, entry} of this.pendingGets.values()) {
      if (duplicateOf.delete(aborted) && duplicateOf.size === 0 && entry !== undefined) {
        this.recorded.splice(this.recorded.indexOf(entry), 1);
      }
    }
  }

  /**
   * Add the masked entry of a message
   *
   * @param kind what went wrong
   * @param page page it went wrong in, missing for a message of a worker
   * @param read returns the raw message
   */
  private record(kind: CleanRunEntryKind, page: Page | undefined, read: () => string): void {
    let text: string;
    try {
      text = maskMessage(read(), this.appOrigins(page));
    } catch {
      // The entry still counts, but neither the message nor the error may be kept, as both can hold a secret
      text = unreadablePlaceholder;
    }

    this.recorded.push({kind, text});
  }

  /**
   * Add the entry of a request: its method, its masked URL and what is wrong with it
   *
   * @param kind what went wrong
   * @param request request it went wrong with
   * @param detail masked rest of the text
   * @returns the entry
   */
  private recordRequest(kind: CleanRunEntryKind, request: Request, detail = ''): CleanRunEntry {
    const url = maskUrl(request.url(), this.originsOfRequest(request));
    const entry = {kind, text: `${request.method()} ${url} ${detail}`.trimEnd(), url};
    this.recorded.push(entry);
    return entry;
  }

  /**
   * Frame that sent a request, `undefined` for one of a service worker or of a popup that still loads
   *
   * @param request request of the context
   */
  private frameOf(request: Request): Frame | undefined {
    try {
      return request.frame();
    } catch {
      // Playwright throws for both, and has no other way to tell
      return undefined;
    }
  }

  /**
   * Origins of the app as far as a request tells: the page a test opens first is the app, even without a base URL
   *
   * @param request request of the context
   */
  private originsOfRequest(request: Request): string[] {
    const frame = this.frameOf(request);
    const origins = this.appOrigins(frame?.page());
    const isFirstNavigation = origins.length === 0 && request.isNavigationRequest() && !frame?.parentFrame();
    return isFirstNavigation ? [this.originOf(request.url())].filter(origin => origin !== undefined) : origins;
  }

  /**
   * Origins whose URLs are reduced to their path
   *
   * @param page page an entry comes from, if it has one
   */
  private appOrigins(page: Page | undefined): string[] {
    return [this.baseOrigin, this.originOf(page?.mainFrame().url())].filter(origin => origin !== undefined);
  }

  /**
   * Name and message without the stack, whose positions change with every build
   *
   * @param error what the page threw, which may be anything
   */
  private describeError(error: unknown): string {
    if (!(error instanceof Error)) {
      return String(error);
    }

    return error.name === '' ? error.message : `${error.name}: ${error.message}`;
  }

  /**
   * Origin of a URL, `undefined` for one without, e.g. `about:blank`
   *
   * @param url URL that may be missing or invalid
   */
  private originOf(url: string | undefined): string | undefined {
    if (url === undefined || !URL.canParse(url)) {
      return undefined;
    }

    const {origin} = new URL(url);
    return origin === 'null' ? undefined : origin;
  }
}
