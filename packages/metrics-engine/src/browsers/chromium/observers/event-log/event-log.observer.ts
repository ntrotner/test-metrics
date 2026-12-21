import type CDP from 'chrome-remote-interface';
import type Protocol from 'devtools-protocol/types/protocol';
import {
  type CompiledEventLogRule,
  compileEventLogRules,
  createEventLogEntry,
  type EventLogEntryInput,
  type EventLogKind,
  eventLogKinds,
  globToRegExp,
  type Metric,
} from '@test-metrics/core';
import {
  type ChromiumMetricObserver,
} from '../../../../types/observers.interfaces';
import {
  nativeChromiumPlugins,
} from '../../plugins';
import {
  consoleErrorType,
} from './event-log.consts';
import {
  type EventLogObserverOptions,
  type EventLogWindow,
} from './event-log.interfaces';

/**
 * Records the console messages, uncaught errors, main-frame navigations and requests of a start/stop window in arrival order.
 * The order across the Runtime, Page and Network domains is best effort, as CDP does not guarantee it.
 */
export class EventLogObserver implements ChromiumMetricObserver {
  public readonly name = 'eventLog';
  public readonly plugins = [
    nativeChromiumPlugins.networkDomainPlugin,
    nativeChromiumPlugins.runtimeDomainPlugin,
    nativeChromiumPlugins.pageDomainPlugin,
  ];

  private readonly kinds: ReadonlySet<EventLogKind>;
  private readonly urlFilter: RegExp | undefined;
  private readonly rules: CompiledEventLogRule[];

  /**
   * Clients with listeners. The reporter connects new clients for every test, so each client is subscribed.
   */
  private readonly subscribedClients = new WeakSet<CDP.Client>();

  /**
   * Events per client since its latest start
   */
  private readonly windows = new WeakMap<CDP.Client, EventLogWindow>();

  constructor(options?: EventLogObserverOptions) {
    this.kinds = new Set(options?.kinds ?? eventLogKinds);
    const urlFilter = options?.urlFilter;
    this.urlFilter = typeof urlFilter === 'string' ? globToRegExp(urlFilter) : urlFilter;
    this.rules = compileEventLogRules(options?.normalize ?? []);
  }

  /**
   * @inheritdoc
   */
  public async onStart(accumulator: Metric, developmentTools: CDP.Client): Promise<void> {
    this.windows.set(developmentTools, this.createWindow());
    this.common(accumulator, developmentTools);
  }

  /**
   * @inheritdoc
   */
  public async onSampling(accumulator: Metric, developmentTools: CDP.Client): Promise<void> {
    this.common(accumulator, developmentTools);
  }

  /**
   * @inheritdoc
   */
  public async onStop(accumulator: Metric, developmentTools: CDP.Client): Promise<void> {
    this.common(accumulator, developmentTools);
  }

  /**
   * Subscribes the client on first use and writes the counters of its window
   *
   * @param accumulator metrics of the hook
   * @param client client of the target
   */
  private common(accumulator: Metric, client: CDP.Client): void {
    if (!this.subscribedClients.has(client)) {
      this.setupListeners(client);
    }

    Object.assign(accumulator, this.windows.get(client)?.counters);
  }

  /**
   * Registers the listeners of the enabled kinds only
   *
   * @param client client of the target
   */
  private setupListeners(client: CDP.Client): void {
    this.subscribedClients.add(client);
    if (!this.windows.has(client)) {
      this.windows.set(client, this.createWindow());
    }

    const subscriptions: Record<EventLogKind, () => void> = {
      console: () => client.Runtime.consoleAPICalled(event => {
        this.record(client, {kind: 'console', type: event.type, args: event.args.map(argument => this.describeArgument(argument))});
      }),
      error: () => client.Runtime.exceptionThrown(({exceptionDetails}) => {
        this.record(client, {kind: 'error', description: exceptionDetails.exception?.description, text: exceptionDetails.text});
      }),
      navigation: () => client.Page.frameNavigated(({frame}) => {
        if (frame.parentId === undefined) {
          this.record(client, {kind: 'navigation', url: frame.url});
        }
      }),
      request: () => client.Network.requestWillBeSent(({request}) => {
        this.record(client, {kind: 'request', method: request.method, url: request.url});
      }),
    };
    for (const kind of this.kinds) {
      subscriptions[kind]();
    }
  }

  /**
   * Adds the normalised entry of an event to the window of its client and counts it
   *
   * @param client client the event came from
   * @param input fields of the event
   */
  private record(client: CDP.Client, input: EventLogEntryInput): void {
    const window = this.windows.get(client);
    if (window === undefined || !this.matchesUrlFilter(input)) {
      return;
    }

    window.entries.push(createEventLogEntry(input, this.rules));
    const {counters} = window;
    counters.totalEventLogEvents++;
    if (input.kind === 'console' && input.type === consoleErrorType) {
      counters.totalConsoleErrors++;
    } else if (input.kind === 'error') {
      counters.totalPageErrors++;
    } else if (input.kind === 'navigation') {
      counters.totalNavigations++;
    }
  }

  /**
   * Whether the url of a request or navigation matches `urlFilter`; console messages and errors always match
   *
   * @param input fields of the event
   */
  private matchesUrlFilter(input: EventLogEntryInput): boolean {
    if (this.urlFilter === undefined || input.kind === 'console' || input.kind === 'error') {
      return true;
    }

    return this.urlFilter.test(input.url);
  }

  /**
   * Text of a console argument: primitives by value, objects by their description, as CDP sends no value for them
   *
   * @param argument remote object of the argument
   */
  private describeArgument(argument: Protocol.Runtime.RemoteObject): string {
    return this.describePrimitive(argument.value) ?? argument.unserializableValue ?? argument.description ?? argument.type;
  }

  /**
   * Text of a primitive console value, or undefined for objects and missing values
   *
   * @param value `value` of the remote object, untyped in the protocol
   */
  private describePrimitive(value: unknown): string | undefined {
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      return String(value);
    }

    return value === null ? 'null' : undefined;
  }

  /**
   * Empty window without entries
   */
  private createWindow(): EventLogWindow {
    return {
      entries: [],
      counters: {
        totalEventLogEvents: 0, totalConsoleErrors: 0, totalPageErrors: 0, totalNavigations: 0,
      },
    };
  }
}
