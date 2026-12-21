import type CDP from 'chrome-remote-interface';
import {
  type Metric,
  enhanceGarbageCollectionPlugin,
  assignConfig,
  Lock,
  Logger,
} from '@test-metrics/core';
import {
  type ChromiumMeasurePlugin,
  type ChromiumMetricObserver,
} from '../../../../types/observers.interfaces';
import {
  nativeChromiumPlugins,
} from '../../plugins';
import {
  type RuleUsage,
  type ScriptCoverage,
  isPreciseCoverageResult,
  isRuleUsageResult,
  isScriptSourceResult,
  isStyleSheetAddedEvent,
  isStyleSheetRemovedEvent,
  isStyleSheetTextResult,
  pageStyleSheetOrigin,
  skippedScriptUrlPrefixes,
  summarizeCoverage,
} from '../../../../helpers/performance/coverage-summary';
import {
  type CoverageObserverOptions,
} from './coverage.interfaces';
import {
  defaultCoverageObserverOptions,
} from './coverage.consts';

/**
 * Reports how many characters of the shipped JS and CSS a test or step used and left unused, from V8's precise coverage and Chromium's CSS rule usage
 */
export class CoverageObserver implements ChromiumMetricObserver {
  public readonly name = 'coverage';
  public readonly plugins: ChromiumMeasurePlugin[];

  private readonly options: CoverageObserverOptions = {...defaultCoverageObserverOptions};

  private readonly startLock = new Lock();

  private readonly styleSheets = new WeakMap<CDP.Client, Set<string>>();

  constructor(options?: Partial<CoverageObserverOptions>) {
    assignConfig(this.options, options);
    this.plugins = [
      ...(this.options.js ? [nativeChromiumPlugins.profilerDomainPlugin] : []),
      ...(this.options.css ? [nativeChromiumPlugins.cssDomainPlugin] : []),
    ];
    enhanceGarbageCollectionPlugin(nativeChromiumPlugins.heapGarbageCollectorPlugin, this, this.options);
  }

  /**
   * @inheritdoc
   */
  public async onStart(_accumulator: Metric, developmentTools: CDP.Client): Promise<void> {
    const unlock = this.startLock.lock();
    if (unlock === false) {
      throw new Error('CoverageObserver.onStart command failed: Start already running');
    }

    try {
      if (this.options.js) {
        await developmentTools.Debugger.enable({});
        await developmentTools.Profiler.startPreciseCoverage({callCount: false, detailed: this.options.detailed});
      }

      if (this.options.css) {
        this.trackStyleSheets(developmentTools);
        await developmentTools.CSS.startRuleUsageTracking();
      }
    } catch (error: unknown) {
      throw new Error(`CoverageObserver.onStart command failed: ${String(error)}`, {cause: error});
    } finally {
      unlock();
    }
  }

  /**
   * Takes nothing, as taking the coverage resets its counters
   */
  public async onSampling(_accumulator: Metric, _developmentTools: CDP.Client): Promise<void> {}

  /**
   * @inheritdoc
   */
  public async onStop(accumulator: Metric, developmentTools: CDP.Client): Promise<void> {
    try {
      const scripts = this.options.js ? await this.takeScriptCoverage(developmentTools) : [];
      const scriptLengths = await this.readLengths(scripts.map(script => script.scriptId), async scriptId => this.readScriptLength(scriptId, developmentTools));
      const styleSheetIds = this.options.css ? [...this.styleSheets.get(developmentTools) ?? []] : [];
      const rules = this.options.css ? await this.takeRuleUsage(developmentTools) : [];
      const styleSheetLengths = await this.readLengths(styleSheetIds, async styleSheetId => this.readStyleSheetLength(styleSheetId, developmentTools));
      Object.assign(accumulator, summarizeCoverage({
        js: this.options.js, css: this.options.css, scripts, scriptLengths, rules, styleSheetLengths,
      }));
    } catch (error: unknown) {
      throw new Error(`CoverageObserver.onStop command failed: ${String(error)}`, {cause: error});
    }
  }

  /**
   * Takes the coverage of the scripts the page did ship and stops precise coverage, also when taking it failed
   *
   * @param developmentTools CDP client of the page
   */
  private async takeScriptCoverage(developmentTools: CDP.Client): Promise<ScriptCoverage[]> {
    let response: unknown;
    try {
      response = await developmentTools.Profiler.takePreciseCoverage();
    } finally {
      await developmentTools.Profiler.stopPreciseCoverage();
    }

    if (!isPreciseCoverageResult(response)) {
      throw new Error('Profiler.takePreciseCoverage returned an unexpected payload');
    }

    return response.result.filter(script => !skippedScriptUrlPrefixes.some(prefix => script.url.startsWith(prefix)));
  }

  /**
   * Reads the length of each script or stylesheet; one whose length cannot be read is left out, so it counts on
   * neither side
   *
   * @param ids ids of the scripts or stylesheets
   * @param readLength reads the length of one of them, undefined if it cannot
   */
  private async readLengths(ids: string[], readLength: (id: string) => Promise<number | undefined>): Promise<Map<string, number>> {
    const lengths = await Promise.all(ids.map(async id => ({id, length: await readLength(id)})));
    const lengthsById = new Map<string, number>();
    for (const {id, length} of lengths) {
      if (length !== undefined) {
        lengthsById.set(id, length);
      }
    }

    return lengthsById;
  }

  /**
   * Reads the length of one script in UTF-16 characters, the unit of V8's offsets
   *
   * @param scriptId id of the script in V8
   * @param developmentTools CDP client of the page
   */
  private async readScriptLength(scriptId: string, developmentTools: CDP.Client): Promise<number | undefined> {
    let response: unknown;
    try {
      response = await developmentTools.Debugger.getScriptSource({scriptId});
    } catch (error: unknown) {
      Logger.warning(`CoverageObserver skips script ${scriptId}, its source could not be read`, String(error));
      return undefined;
    }

    if (!isScriptSourceResult(response)) {
      throw new Error(`Debugger.getScriptSource returned an unexpected payload for script ${scriptId}`);
    }

    return response.scriptSource.length;
  }

  /**
   * Keeps the stylesheets of a page from its first start on: Chromium announces a stylesheet once, when the page adds it
   * after the CSS domain is enabled, and removes it again on a navigation, so a stylesheet without a used rule still
   * counts as unused in a later step
   *
   * @param developmentTools CDP client of the page
   */
  private trackStyleSheets(developmentTools: CDP.Client): void {
    if (this.styleSheets.has(developmentTools)) {
      return;
    }

    const styleSheetIds = new Set<string>();
    this.styleSheets.set(developmentTools, styleSheetIds);
    developmentTools.CSS.styleSheetAdded((event: unknown) => {
      if (isStyleSheetAddedEvent(event) && event.header.origin === pageStyleSheetOrigin) {
        styleSheetIds.add(event.header.styleSheetId);
      }
    });
    developmentTools.CSS.styleSheetRemoved((event: unknown) => {
      if (isStyleSheetRemovedEvent(event)) {
        styleSheetIds.delete(event.styleSheetId);
      }
    });
  }

  /**
   * Reads the length of one stylesheet in characters, the unit of the rule offsets
   *
   * @param styleSheetId id of the stylesheet
   * @param developmentTools CDP client of the page
   */
  private async readStyleSheetLength(styleSheetId: string, developmentTools: CDP.Client): Promise<number | undefined> {
    let response: unknown;
    try {
      response = await developmentTools.CSS.getStyleSheetText({styleSheetId});
    } catch (error: unknown) {
      Logger.warning(`CoverageObserver skips stylesheet ${styleSheetId}, its text could not be read`, String(error));
      return undefined;
    }

    if (!isStyleSheetTextResult(response)) {
      throw new Error(`CSS.getStyleSheetText returned an unexpected payload for stylesheet ${styleSheetId}`);
    }

    return response.text.length;
  }

  /**
   * Stops the CSS rule usage tracking and returns the rules it saw
   *
   * @param developmentTools CDP client of the page
   */
  private async takeRuleUsage(developmentTools: CDP.Client): Promise<RuleUsage[]> {
    const response: unknown = await developmentTools.CSS.stopRuleUsageTracking();
    if (!isRuleUsageResult(response)) {
      throw new Error('CSS.stopRuleUsageTracking returned an unexpected payload');
    }

    return response.ruleUsage;
  }
}
