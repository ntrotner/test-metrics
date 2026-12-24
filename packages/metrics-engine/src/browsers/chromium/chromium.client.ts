import CDP from 'chrome-remote-interface';
import {
  type SupportedBrowsers,
  type HookOrder,
  type TargetMetric,
  type AppliedConditions,
  type SnapshotOptions,
  Lock,
  Logger,
} from '@test-metrics/core';
import {
  type BrowserClient,
} from '../browser.interfaces';
import {
  type ProjectSettings,
} from '../../types/clients.interfaces';
import {
  type ChromiumMetricObserver,
} from '../../types/observers.interfaces';
import {
  createSnapshotRecorder,
  defaultSnapshotOptions,
} from '../../helpers/performance/snapshot';
import {
  createThrottlingPlugin,
} from './plugins/throttling/throttling.plugin';

/**
 * Targets that load content and therefore can be throttled
 */
const throttledTargetTypes = new Set(['page', 'iframe']);

/**
 * Measures Chromium through its remote debugging port, with one CDP connection per page or iframe
 */
export class ChromiumClient implements BrowserClient {
  /**
   * Chrome dev tools protocol client
   */
  protected readonly clients: Record<string, CDP.Client> = {};

  /**
   * Chrome dev tools target for metadata extraction
   */
  protected readonly targets: Record<string, Partial<CDP.Target>> = {};

  /**
   * Lock to indicate if connection request is going on
   */
  private readonly connectLock = new Lock();

  /**
   * Indicates if all options are correctly set for connection
   */
  private areClientOptionsValid = false;

  /**
   * @param options project settings, e.g. the launch arguments with the debugging port
   * @param conditions throttling to apply to every target
   * @param snapshotOptions whether observers may record snapshots, disabled by default
   */
  constructor(
    private readonly options: ProjectSettings,
    private readonly conditions?: AppliedConditions,
    private readonly snapshotOptions: SnapshotOptions = defaultSnapshotOptions,
  ) {}

  /**
   * @inheritdoc
   */
  public async connect(): Promise<void> {
    let unlockCallback = this.connectLock.lock();
    while (unlockCallback === false) {
      unlockCallback = this.connectLock.lock();
    }

    try {
      const customOptions = this.buildOptions();
      const targetList = await CDP.List(customOptions);
      await Promise.allSettled(targetList.map(async target => this.connectToTarget(target)));
    } catch {
      // The browser is not listening yet; the next measurement connects again
    }

    unlockCallback();
  }

  /**
   * @inheritdoc
   */
  public async getMetric(metric: ChromiumMetricObserver, hookOrder: HookOrder): Promise<TargetMetric[]> {
    let newConnectionRequests: Promise<void> | undefined;
    if (this.connectLock.isLocked()) {
      await this.connectLock.notifyOnUnlock();
    } else {
      newConnectionRequests = this.connect();
    }

    const currentAvailableTargets = this.targetsFor(metric);
    const targetMetric: Record<string, TargetMetric> = {};
    const metricRequests = [];

    // The known targets are measured while the connection looks for new ones, so a failure is caught here:
    // it would go unhandled until the connection is done, which ends the process
    const fetchInto = async (targetId: string) => {
      try {
        const fetched = await this.runPredefinedMetricFetch(targetId, metric, hookOrder);
        if (fetched) {
          targetMetric[targetId] = fetched;
        }
      } catch (error: unknown) {
        Logger.warning(`Failed to fetch metric ${metric.name} in ${hookOrder} for target`, targetId, String(error));
      }
    };

    metricRequests.push(...currentAvailableTargets.map(async targetId => fetchInto(targetId)));

    await newConnectionRequests;
    const newTargets = this.targetsFor(metric).filter(targetId => !currentAvailableTargets.includes(targetId));
    if (newTargets.length > 0) {
      metricRequests.push(...newTargets.map(async targetId => fetchInto(targetId)));
    }

    await Promise.all(metricRequests);
    for (const [targetId, fetched] of Object.entries(targetMetric)) {
      Object.assign(fetched, {...this.targets[targetId]});
    }

    return Object.values(targetMetric);
  }

  /**
   * Cleans up client connection.
   * If `targetId` is not provided, then all clients are destroyed.
   *
   * @param targetId id of the client to destroy
   */
  public async destroy(targetId?: string): Promise<void> {
    const listOfClients: string[] = [];

    if (targetId) {
      listOfClients.push(targetId);
    } else {
      listOfClients.push(...Object.keys(this.clients));
    }

    for (const id of listOfClients) {
      const client = this.clients[id];
      if (client === undefined) {
        continue;
      }

      try {
        client.send('IO.close', () => {});
      } catch {
        // The client is already disconnected and is dropped below anyway
      }

      // eslint-disable-next-line @typescript-eslint/no-dynamic-delete -- drops the closed target from the record keyed by target id
      delete this.clients[id];
      // eslint-disable-next-line @typescript-eslint/no-dynamic-delete -- drops the closed target from the record keyed by target id
      delete this.targets[id];
    }
  }

  /**
   * @inheritdoc
   */
  public getBrowserName(): SupportedBrowsers {
    return 'chromium';
  }

  /**
   * Apply the throttling conditions to a newly connected page or frame
   *
   * @param client CDP client of the target
   * @param target target to throttle
   */
  protected async applyConditions(client: CDP.Client, target: Pick<CDP.Target, 'type' | 'url'>): Promise<void> {
    if (!this.conditions || !throttledTargetTypes.has(target.type)) {
      return;
    }

    try {
      await createThrottlingPlugin(this.conditions)(client);
    } catch (error: unknown) {
      Logger.warning(`Failed to apply conditions "${this.conditions.description}" to target`, target.url, String(error));
    }
  }

  /**
   * Targets an observer is measured on, by default all connected targets
   *
   * @param _metric observer to measure
   */
  protected targetsFor(_metric: ChromiumMetricObserver): string[] {
    return Object.keys(this.clients);
  }

  /**
   * Fetch metric for a target
   *
   * @param targetId target to measure
   * @param metric type of metric or observer
   * @param hookOrder whether the metric is measured at the start, the stop or while sampling
   * @returns the metric of the target, undefined if the target has no client
   */
  private async runPredefinedMetricFetch(targetId: string, metric: ChromiumMetricObserver, hookOrder: HookOrder): Promise<TargetMetric | undefined> {
    const newTargetMetric: TargetMetric = {
      metric: {},
    };

    const client = this.clients[targetId];
    if (client === undefined) {
      return undefined;
    }

    await this.runPlugins(targetId, metric);
    const recorder = createSnapshotRecorder({options: this.snapshotOptions, target: targetId});
    await metric[hookOrder](newTargetMetric.metric, client, recorder);
    const snapshots = recorder.collected();
    if (snapshots !== undefined) {
      newTargetMetric.snapshots = snapshots;
    }

    return newTargetMetric;
  }

  /**
   * Builds options object to use for CDP
   *
   * @param targetId target to run CDP on, the browser itself without one
   */
  private buildOptions(targetId?: string): CDP.Options {
    const options: CDP.Options = {
      host: 'localhost',
      port: 9222,
    };

    let foundPort = false;
    for (const argument of this.options.launchOptions?.args ?? []) {
      const [, port] = argument.split('=');
      if (argument.includes('--remote-debugging-port') && port !== undefined) {
        options.port = Number(port.trim());
        foundPort = true;
      }
    }

    if (!this.areClientOptionsValid && foundPort) {
      Logger.info('Port for Chromium found', options.port);
      this.areClientOptionsValid = true;
    } else if (!this.areClientOptionsValid && !foundPort) {
      Logger.error('Port for Chromium not found. Metrics fetch will not work!');
    }

    if (targetId) {
      options.target = targetId;
    }

    return options;
  }

  /**
   * Check client to target and create new connection if not available
   *
   * @param target reference to run CDP commands on
   */
  private async connectToTarget(target: CDP.Target) {
    if (this.clients[target.id] !== undefined) {
      this.targets[target.id] = target;
      return;
    }

    try {
      const customOptions = this.buildOptions(target.id);
      const client = await CDP(customOptions);
      // Throttle before the target is measured for the first time
      await this.applyConditions(client, target);
      this.clients[target.id] = client;
      this.targets[target.id] = target;
      client.on('disconnect', async () => {
        await this.destroy(target.id);
      });
    } catch {
      // A target can close between CDP.List() and the connection, it is then not measured
    }
  }

  /**
   * Runs every plugin for a metric.
   *
   * @param targetId target to fill
   * @param metric observer whose plugins run
   */
  private async runPlugins(targetId: string, metric: ChromiumMetricObserver) {
    const client = this.clients[targetId];
    if (client === undefined) {
      return;
    }

    for (const plugin of metric.plugins) {
      try {
        // eslint-disable-next-line no-await-in-loop -- plugins can depend on the execution order
        await plugin(client);
      } catch (error) {
        Logger.warning('Plugin failed for target', targetId, String(error));
      }
    }
  }
}
