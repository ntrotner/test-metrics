import type CDP from 'chrome-remote-interface';
import {
  type AppliedConditions,
  type SnapshotOptions,
  type MetricObserver,
} from '@test-metrics/core';
import {
  ChromiumClient,
} from './chromium.client';
import {
  playwrightTargetType,
} from './chromium-session.consts';
import {
  isCdpClient,
  isListener,
  isParameters,
} from './chromium-session.guards';
import {
  type CdpSessionLike,
  type CommandCallback,
} from './chromium-session.interfaces';

/**
 * Make a Playwright CDP session usable like a `chrome-remote-interface` client, which observers expect:
 * - `client.send(method, parameters?, callback?)` resolves a promise or calls the callback
 * - `client.Domain.command(parameters?)` sends the command
 * - `client.Domain.event(listener)` subscribes to the event and returns an unsubscribe function
 * - `client.on(event, listener)` subscribes to an event
 *
 * @param session CDP session of a page
 */
export function createCdpSessionClient(session: CdpSessionLike): CDP.Client {
  const send = (method: string, parametersOrCallback?: Record<string, unknown> | CommandCallback, callback?: CommandCallback): Promise<unknown> | undefined => {
    const parameters = typeof parametersOrCallback === 'function' ? undefined : parametersOrCallback;
    const done = typeof parametersOrCallback === 'function' ? parametersOrCallback : callback;
    if (!done) {
      return session.send(method, parameters);
    }

    void (async () => {
      try {
        done(false, await session.send(method, parameters));
      } catch (error: unknown) {
        done(true, error);
      }
    })();

    return undefined;
  };

  const subscribe = (event: string, listener: (parameters: unknown) => void) => {
    session.on(event, listener);
    return () => session.off(event, listener);
  };

  const domain = (name: string) => new Proxy({}, {
    get: (_, member) => (argument?: unknown): (() => unknown) | Promise<unknown> => {
      if (isListener(argument)) {
        return subscribe(`${name}.${String(member)}`, argument);
      }

      return isParameters(argument)
        ? session.send(`${name}.${String(member)}`, argument)
        : Promise.reject(new TypeError(`Invalid parameters of ${name}.${String(member)}`));
    },
  });

  const client: unknown = new Proxy({send, on: subscribe}, {
    get(target, property) {
      if (property in target) {
        const member: unknown = Reflect.get(target, property);
        return member;
      }

      // Promise resolution checks `then`, which must not look like a CDP domain
      if (typeof property !== 'string' || property === 'then' || !/^[A-Z]/.test(property)) {
        return undefined;
      }

      return domain(property);
    },
  });

  if (!isCdpClient(client)) {
    throw new TypeError('The CDP session client needs send and on');
  }

  return client;
}

/**
 * Chromium client on CDP sessions that were opened by Playwright, instead of a remote debugging port
 */
export class ChromiumSessionClient extends ChromiumClient {
  /**
   * @param conditions throttling to apply to every page that is added
   * @param snapshotOptions whether observers may record snapshots, disabled by default
   */
  constructor(conditions?: AppliedConditions, snapshotOptions?: SnapshotOptions) {
    super({}, conditions, snapshotOptions);
  }

  /**
   * Targets are added by the owner of the sessions, so there is nothing to discover
   */
  public override async connect(): Promise<void> {}

  /**
   * Measure a target from now on
   *
   * @param target metadata of the target, e.g. id and url
   * @param client CDP connection to the target
   */
  public addTarget(target: Pick<CDP.Target, 'id' | 'type' | 'url'>, client: CDP.Client): void {
    this.clients[target.id] = client;
    this.targets[target.id] = target;
  }

  /**
   * Apply the throttling conditions to a page, before it is added and measured for the first time
   *
   * @param client CDP connection to the page
   * @param url current url of the page
   */
  public async throttlePage(client: CDP.Client, url: string): Promise<void> {
    await this.applyConditions(client, {type: 'page', url});
  }

  /**
   * Update the metadata of a target, e.g. after a navigation
   *
   * @param targetId CDP id of the target to update
   * @param target changed metadata
   */
  public updateTarget(targetId: string, target: Partial<CDP.Target>): void {
    const current = Object.hasOwn(this.targets, targetId) ? this.targets[targetId] : undefined;
    if (current !== undefined) {
      Object.assign(current, target);
    }
  }

  /**
   * Observers of recordings of Playwright run on the recording target, all others on the pages
   *
   * @param metric observer to measure
   */
  protected override targetsFor(metric: MetricObserver<CDP.Client>): string[] {
    const isPlaywrightObserver = metric.capabilities?.includes('playwright') ?? false;
    return Object.keys(this.clients).filter(targetId => (this.targets[targetId]?.type === playwrightTargetType) === isPlaywrightObserver);
  }
}

/**
 * Client of the virtual target of `withPerformance`. The target has no page, so every command fails,
 * also commands with a callback like the `IO.close` when the target is destroyed.
 */
export function createRecordingClient(): CDP.Client {
  return createCdpSessionClient({
    async send(method: string) {
      throw new Error(`${method} is not available, the recording target has no page`);
    },
    on() {},
    off() {},
  });
}
