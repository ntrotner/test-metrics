import type CDP from 'chrome-remote-interface';
import {
  type Metric,
  Logger,
  assignConfig,
} from '@test-metrics/core';
import {
  type ChromiumMetricObserver,
} from '../../../../types/observers.interfaces';
import {
  evaluatePageObject,
} from '../../../../helpers/performance/page-evaluation';
import {
  summarizeStoreActions,
} from '../../../../helpers/performance/store-actions-summary';
import {
  storeActionsDroppedMetric,
} from '../../../../helpers/performance/store-actions-summary/store-actions-summary.consts';
import {
  nativeChromiumPlugins,
} from '../../plugins';
import {
  storeActionsShimSource,
  storeActionsStateKey,
} from '../../plugins/store-actions-script/store-actions-script.consts';
import {
  defaultMaxActions,
  defaultMaxTypes,
} from './store-actions.consts';
import {
  isStoreActionsSnapshot,
} from './store-actions.guards';
import {
  type StoreActionsObserverOptions,
  type StoreActionsSnapshot,
} from './store-actions.interfaces';

/**
 * Records the actions a store sends to the Redux DevTools extension (NgRx, NGXS, Zustand, Redux) since the
 * latest start, through a shim that stands in for the extension. Only the action types and, unless `payload`
 * is `none`, an md5 digest of the payloads leave the page; the state is never read.
 *
 * Output keys are `storeActions:count`, `storeActions:count:<type>`, `storeActions:sequence`,
 * `storeActions:payloadDigest` and `storeActions:dropped`, which includes the actions beyond the page buffer.
 */
export class StoreActionsObserver implements ChromiumMetricObserver {
  public readonly name = 'storeActions';
  public readonly plugins = [
    nativeChromiumPlugins.storeActionsScriptPlugin,
  ];

  private readonly options: StoreActionsObserverOptions = {
    ignoreTypes: [],
    payload: 'hash',
    maxActions: defaultMaxActions,
    maxTypes: defaultMaxTypes,
  };

  private warned = false;

  constructor(options?: Partial<StoreActionsObserverOptions>) {
    assignConfig(this.options, options);
  }

  /**
   * Evaluates the shim into the current document, as the registered script only runs in new documents,
   * and clears the actions recorded so far
   *
   * @inheritdoc
   */
  public async onStart(accumulator: Metric, developmentTools: CDP.Client): Promise<void> {
    await this.common(accumulator, developmentTools, true);
  }

  /**
   * @inheritdoc
   */
  public async onSampling(accumulator: Metric, developmentTools: CDP.Client): Promise<void> {
    await this.common(accumulator, developmentTools, false);
  }

  /**
   * @inheritdoc
   */
  public async onStop(accumulator: Metric, developmentTools: CDP.Client): Promise<void> {
    await this.common(accumulator, developmentTools, false);
  }

  /**
   * Read the page buffer and write its summary into the accumulator; a page without the shim writes nothing
   */
  private async common(accumulator: Metric, client: CDP.Client, reset: boolean): Promise<void> {
    const snapshot = await evaluatePageObject(client, this.getSnapshotExpression(reset));
    if (!isStoreActionsSnapshot(snapshot)) {
      return;
    }

    this.warnOnce(snapshot);
    const summary = summarizeStoreActions(snapshot.actions, this.options);
    const dropped = summary[storeActionsDroppedMetric];
    Object.assign(accumulator, summary, {
      [storeActionsDroppedMetric]: (typeof dropped === 'number' ? dropped : 0) + snapshot.overflow,
    });
  }

  /**
   * Logs once per observer that the actions are incomplete: another extension took the place of the shim,
   * or payloads were cut or could not be read
   */
  private warnOnce(snapshot: StoreActionsSnapshot): void {
    if (this.warned || (!snapshot.foreign && snapshot.truncated === 0 && snapshot.failed === 0)) {
      return;
    }

    this.warned = true;
    const counts = `truncated payloads ${snapshot.truncated}, unreadable payloads ${snapshot.failed}`;
    Logger.warning(`[storeActions] the recorded actions are incomplete: foreign DevTools extension ${String(snapshot.foreign)}, ${counts}`);
  }

  /**
   * Copies the buffer of the shim, on reset after it was cleared and with the shim evaluated first
   *
   * @param reset whether to clear the actions and the overflow
   */
  private getSnapshotExpression(reset: boolean): string {
    return `
  ${reset ? storeActionsShimSource : ''}
  ((key, reset) => {
    const buffer = window[key];
    if (!buffer) return null;
    if (reset) {
      buffer.actions.length = 0;
      buffer.overflow = 0;
    }

    return {
      actions: buffer.actions.slice(),
      overflow: buffer.overflow,
      truncated: buffer.truncated,
      failed: buffer.failed,
      foreign: buffer.foreign,
    };
  })(${JSON.stringify(storeActionsStateKey)}, ${String(reset)})
`;
  }
}
