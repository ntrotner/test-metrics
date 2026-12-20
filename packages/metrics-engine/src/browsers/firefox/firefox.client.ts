import {
  type ObserverCapability,
  Logger,
} from '@test-metrics/core';
import {
  createCdpSessionClient,
} from '../chromium/chromium-session.client';
import {
  EvaluateClient,
} from '../evaluate';
import {
  isBidiEndpoint,
  toBidiSessionEndpoint,
} from '../../helpers/network/bidi-endpoint';
import {
  createBidiSession,
} from '../../helpers/network/bidi-session';
import {
  BidiConnection,
} from '../../helpers/platform/bidi-connection';
import {
  readBidiEndpoint,
} from '../../helpers/platform/bidi-log';
import {
  bidiBrowsingContextEvents,
  bidiFallbackWarning,
} from './firefox.consts';
import {
  isBidiBrowsingContext,
  isBidiBrowsingContextTree,
} from './firefox.guards';
import {
  type BidiConnector,
  type FirefoxBidiOptions,
} from './firefox.interfaces';

/**
 * Opens a WebDriver BiDi connection over Node's built-in WebSocket
 *
 * @param endpoint WebSocket URL of the endpoint
 */
const openBidiConnection: BidiConnector = async endpoint => BidiConnection.open(new WebSocket(endpoint));

/**
 * Firefox client, which measures the network activity of every tab over WebDriver BiDi when Firefox offers an endpoint,
 * and otherwise only evaluates in the pages that are added, as Firefox has no Chrome DevTools Protocol
 */
export class FirefoxClient extends EvaluateClient {
  /**
   * The attempt to connect that is running, which concurrent measurements share, as Firefox allows one BiDi session
   */
  private attaching: Promise<void> | undefined;

  private connection: BidiConnection | undefined;

  /**
   * Tabs measured over the BiDi connection, which go with it, unlike the pages added for `page.evaluate`
   */
  private readonly bidiContexts = new Set<string>();

  /**
   * Set when no endpoint is configured or found, which no later attempt changes
   */
  private unconfigured = false;

  private warned = false;

  /**
   * @param bidi where to find the WebDriver BiDi endpoint, none measures via `page.evaluate` only
   */
  constructor(private readonly bidi: FirefoxBidiOptions = {}) {
    super('firefox');
  }

  /**
   * Opens a BiDi session and measures its tabs, or logs one warning why it cannot and stays on `page.evaluate`.
   * Tries again on every call until the session is open, as the reporter measures the first test before its worker launches Firefox.
   */
  public override async connect(): Promise<void> {
    if (this.connection !== undefined || this.unconfigured) {
      return;
    }

    this.attaching ??= this.attach();
    try {
      await this.attaching;
    } finally {
      this.attaching = undefined;
    }
  }

  /**
   * Drops the targets, and closes the BiDi connection, which ends its session, when no target is given
   *
   * @param targetId id of the target to drop
   */
  public override async destroy(targetId?: string): Promise<void> {
    await super.destroy(targetId);
    if (targetId === undefined) {
      this.bidiContexts.clear();
      this.connection?.close();
      this.connection = undefined;
      return;
    }

    this.bidiContexts.delete(targetId);
  }

  /**
   * Adds `bidi-network` while the BiDi session is open
   */
  protected override availableCapabilities(): readonly ObserverCapability[] {
    return this.connection === undefined ? super.availableCapabilities() : [...super.availableCapabilities(), 'bidi-network'];
  }

  private async attach(): Promise<void> {
    let endpoint: string;
    try {
      endpoint = await this.endpoint();
    } catch (error: unknown) {
      this.unconfigured = true;
      this.warnOnce(error);
      return;
    }

    try {
      const connection = await (this.bidi.connect ?? openBidiConnection)(endpoint);
      this.connection = connection;
      connection.onClose(() => {
        this.warnOnce(new Error('The BiDi endpoint closed the connection'));
        void this.dropConnection();
      });
      await this.openSession(connection);
    } catch (error: unknown) {
      this.warnOnce(error);
      await this.dropConnection();
    }
  }

  /**
   * Closes the connection and drops the tabs measured over it, which keeps the pages added for `page.evaluate`
   */
  private async dropConnection(): Promise<void> {
    this.connection?.close();
    this.connection = undefined;
    await Promise.all([...this.bidiContexts].map(async contextId => this.destroy(contextId)));
  }

  /**
   * Logs why Firefox is measured via `page.evaluate` for the first failed attempt only, as later ones fail alike
   *
   * @param error why the attempt failed
   */
  private warnOnce(error: unknown): void {
    if (!this.warned) {
      this.warned = true;
      Logger.warning(bidiFallbackWarning, String(error));
    }
  }

  /**
   * Endpoint from the options, or else from the log of Firefox
   */
  private async endpoint(): Promise<string> {
    const endpoint = this.bidi.endpoint ?? (this.bidi.logPath === undefined ? undefined : await readBidiEndpoint(this.bidi.logPath));
    if (endpoint === undefined) {
      throw new Error('No endpoint is configured in firefoxBidiEndpoint or firefoxBidiLogPath');
    }

    const url: unknown = endpoint;
    if (!isBidiEndpoint(url)) {
      throw new Error(`${endpoint} is no ws: or wss: URL`);
    }

    return toBidiSessionEndpoint(url);
  }

  /**
   * Starts the session and follows its tabs, which a refused or unanswered `session.new` rejects
   *
   * @param connection connection to the endpoint
   */
  private async openSession(connection: BidiConnection): Promise<void> {
    await connection.send('session.new', {capabilities: {}});
    connection.on(bidiBrowsingContextEvents.created, parameters => {
      this.addContext(connection, parameters);
    });
    connection.on(bidiBrowsingContextEvents.destroyed, parameters => {
      if (isBidiBrowsingContext(parameters)) {
        void this.destroy(parameters.context);
      }
    });
    connection.on(bidiBrowsingContextEvents.navigated, parameters => {
      if (isBidiBrowsingContext(parameters)) {
        this.updateTarget(parameters.context, {url: parameters.url});
      }
    });
    await connection.send('session.subscribe', {events: Object.values(bidiBrowsingContextEvents)});

    const tree = await connection.send('browsingContext.getTree', {maxDepth: 0});
    if (!isBidiBrowsingContextTree(tree)) {
      throw new Error('browsingContext.getTree returned a malformed result');
    }

    for (const context of tree.contexts) {
      this.addContext(connection, context);
    }
  }

  /**
   * Measures a tab from now on; frames are measured with the tab that contains them
   *
   * @param connection connection with the session
   * @param context browsing context from the tree or its event, still unchecked
   */
  private addContext(connection: BidiConnection, context: unknown): void {
    if (!isBidiBrowsingContext(context)) {
      Logger.warning('Ignored a malformed BiDi browsing context', JSON.stringify(context));
      return;
    }

    if (typeof context.parent === 'string' || Object.hasOwn(this.clients, context.context)) {
      return;
    }

    this.bidiContexts.add(context.context);
    this.addTarget({id: context.context, type: 'page', url: context.url}, createCdpSessionClient(createBidiSession(connection, context.context)));
  }
}
