import type CDP from 'chrome-remote-interface';
import {
  type Metric,
  assignConfig,
} from '@test-metrics/core';
import {
  type ChromiumMetricObserver,
} from '../../../../types/observers.interfaces';
import {
  evaluatePageObject,
} from '../../../../helpers/performance/page-evaluation';
import {
  defaultMaxDepth,
  defaultMaxPaths,
  flattenState,
} from '../../../../helpers/performance/flatten-state';
import {
  type AppStateObserverOptions,
} from './app-state.interfaces';
import {
  appStateKeySeparator,
  defaultAppStatePrefix,
} from './app-state.consts';

/**
 * Captures the application state returned by the user's `expression` when a step or test stops, e.g.
 * `window.__store.getState()`. The object result is flattened into string keys `<prefix>:<path>`
 * (`appState:user.flags.beta` with `'true'`). Without an expression, on a throw in the page or a result
 * that is not an object, no keys are written.
 */
export class AppStateObserver implements ChromiumMetricObserver {
  public readonly name = 'appState';
  public readonly plugins = [];

  private readonly options: AppStateObserverOptions = {
    prefix: defaultAppStatePrefix,
    maxPaths: defaultMaxPaths,
    maxDepth: defaultMaxDepth,
  };

  constructor(options?: Partial<AppStateObserverOptions>) {
    assignConfig(this.options, options);
  }

  /**
   * @inheritdoc
   */
  public async onStart(_accumulator: Metric, _developmentTools: CDP.Client): Promise<void> {}

  /**
   * @inheritdoc
   */
  public async onSampling(_accumulator: Metric, _developmentTools: CDP.Client): Promise<void> {}

  /**
   * @inheritdoc
   */
  public async onStop(accumulator: Metric, developmentTools: CDP.Client): Promise<void> {
    const {expression, prefix, maxPaths, maxDepth} = this.options;
    if (expression === undefined) {
      return;
    }

    const state = await evaluatePageObject(developmentTools, expression);
    const paths = flattenState(state, {maxPaths, maxDepth});
    for (const [path, value] of Object.entries(paths)) {
      accumulator[`${prefix}${appStateKeySeparator}${path}`] = value;
    }
  }
}
