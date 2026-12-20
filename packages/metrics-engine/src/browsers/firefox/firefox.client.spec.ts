/* eslint-disable @typescript-eslint/naming-convention -- the answers are keyed by the BiDi command names */
import {
  mkdtemp,
  rm,
  writeFile,
} from 'node:fs/promises';
import {
  tmpdir,
} from 'node:os';
import path from 'node:path';
import {
  afterEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import {
  Logger,
} from '@test-metrics/core';
import {
  nativeChromiumObservers,
} from '../chromium/observers';
import {
  createEvaluateClient,
} from '../evaluate';
import {
  BidiEndpointFixture,
  WebSocketFixture,
} from '../../helpers/platform/bidi-connection/bidi-connection.fixture';
import {
  BidiConnection,
} from '../../helpers/platform/bidi-connection';
import {
  FirefoxClient,
} from './firefox.client';

const endpoint = 'ws://127.0.0.1:9222/session';

/**
 * Results of a Firefox that accepts the session and has one tab open on example.com
 */
const acceptingFirefox = {
  'session.new': {sessionId: 'session-1', capabilities: {}},
  'session.subscribe': {subscription: 'subscription-1'},
  'browsingContext.getTree': {
    contexts: [{
      context: 'context-1', url: 'https://example.com/', parent: null, children: [],
    }],
  },
};

/**
 * Client whose connector opens a connection to a fake socket answering like the given browser
 */
function createConnectedClient(results: Record<string, unknown> = acceptingFirefox, options?: {logPath?: string; endpoint?: string}) {
  const socket = new WebSocketFixture();
  socket.answer(results);
  const connect = vi.fn(async (_endpoint: string) => new BidiConnection(socket.socket));
  const client = new FirefoxClient({...options ?? {endpoint}, connect});
  return {socket, connect, client};
}

const noTimings = {
  timeOrigin: 0, requestTime: 0, redirectStart: 0, redirectEnd: 0, fetchStart: 0, dnsStart: 0, dnsEnd: 0,
  connectStart: 0, connectEnd: 0, tlsStart: 0, requestStart: 0, responseStart: 0, responseEnd: 0,
};

/**
 * Parameters of `network.beforeRequestSent` as Firefox sends them for a document of the context
 */
function bidiRequest(context: string, url: string) {
  return {
    context,
    isBlocked: false,
    navigation: null,
    redirectCount: 0,
    timestamp: 1_766_000_000_000,
    request: {
      request: '1', url, method: 'GET', headers: [], cookies: [], headersSize: 0, bodySize: null, destination: 'document', initiatorType: null, timings: noTimings,
    },
  };
}

/**
 * Methods of the commands, in order
 */
function commandMethods(commands: unknown[]): unknown[] {
  return commands.map(command => typeof command === 'object' && command !== null && 'method' in command ? command.method : undefined);
}

/**
 * Methods of the commands the client sent, in order
 */
function sentMethods(socket: WebSocketFixture): unknown[] {
  return commandMethods(socket.sentCommands());
}

describe('Firefox client', () => {
  let firefox: BidiEndpointFixture | undefined;

  afterEach(async () => {
    vi.restoreAllMocks();
    await firefox?.close();
    firefox = undefined;
  });

  it('should open the BiDi session over a real WebSocket with the default connector and measure network activity', async () => {
    const warning = vi.spyOn(Logger, 'warning').mockImplementation(() => {});
    firefox = new BidiEndpointFixture(acceptingFirefox);
    const client = new FirefoxClient({endpoint: await firefox.listen()});
    const networkActivity = new nativeChromiumObservers.networkActivity();

    await client.connect();
    await client.getMetric(networkActivity, 'onStart');
    const [stopped] = await client.getMetric(networkActivity, 'onStop');
    await client.destroy();

    expect({
      paths: firefox.paths,
      commands: commandMethods(firefox.commands),
      target: stopped?.id,
      requests: stopped?.metric['totalNetworkRequests'],
      warnings: warning.mock.calls,
    }).toStrictEqual({
      paths: ['/session'],
      commands: ['session.new', 'session.subscribe', 'browsingContext.getTree', 'session.subscribe', 'session.subscribe'],
      target: 'context-1',
      requests: 0,
      warnings: [],
    });
  });

  it('should connect without targets and measure nothing', async () => {
    vi.spyOn(Logger, 'warning').mockImplementation(() => {});
    const developmentTools = new FirefoxClient();

    await developmentTools.connect();

    expect(developmentTools.getBrowserName()).toBe('firefox');
    await expect(developmentTools.getMetric(new nativeChromiumObservers.usedJsHeapSize(), 'onStop')).resolves.toStrictEqual([]);
  });

  it('should mark observers that need CDP as unsupported in firefox', async () => {
    const warning = vi.spyOn(Logger, 'warning').mockImplementation(() => {});
    const developmentTools = new FirefoxClient();
    developmentTools.addTarget({id: 'page-1', type: 'page', url: 'https://example.com'}, createEvaluateClient(async () => 1, 'firefox'));

    await expect(developmentTools.getMetric(new nativeChromiumObservers.usedJsHeapSize(), 'onStop')).resolves.toStrictEqual([{
      metric: {unsupported: 'usedJsHeapSize'}, id: 'page-1', type: 'page', url: 'https://example.com',
    }]);
    expect(warning).toHaveBeenCalledWith('Observer "usedJsHeapSize" needs the Chrome DevTools Protocol and is not supported in firefox');
  });

  it('should measure the network activity of every tab over WebDriver BiDi when the endpoint accepts a session', async () => {
    const warning = vi.spyOn(Logger, 'warning').mockImplementation(() => {});
    const {socket, client, connect} = createConnectedClient();
    const networkActivity = new nativeChromiumObservers.networkActivity();

    await client.connect();
    await client.getMetric(networkActivity, 'onStart');
    socket.receive({type: 'event', method: 'network.beforeRequestSent', params: bidiRequest('context-1', 'https://example.com/')});
    socket.receive({
      type: 'event',
      method: 'network.responseStarted',
      params: {
        ...bidiRequest('context-1', 'https://example.com/'),
        response: {
          url: 'https://example.com/', protocol: 'h2', status: 200, statusText: 'OK', fromCache: false, headers: [], mimeType: 'text/html', bytesReceived: 100, headersSize: 50, bodySize: 50, content: {size: 50},
        },
      },
    });
    const [stopped] = await client.getMetric(networkActivity, 'onStop');

    expect({
      endpoints: connect.mock.calls,
      commands: sentMethods(socket),
      target: {id: stopped?.id, type: stopped?.type, url: stopped?.url},
      requests: stopped?.metric['totalNetworkRequests'],
      warnings: warning.mock.calls,
    }).toStrictEqual({
      endpoints: [[endpoint]],
      commands: ['session.new', 'session.subscribe', 'browsingContext.getTree', 'session.subscribe', 'session.subscribe'],
      target: {id: 'context-1', type: 'page', url: 'https://example.com/'},
      requests: 1,
      warnings: [],
    });
  });

  it('should keep heap observers unsupported when connected over WebDriver BiDi', async () => {
    vi.spyOn(Logger, 'warning').mockImplementation(() => {});
    const {client} = createConnectedClient();

    await client.connect();

    await expect(client.getMetric(new nativeChromiumObservers.usedJsHeapSize(), 'onStop')).resolves.toStrictEqual([{
      metric: {unsupported: 'usedJsHeapSize'}, id: 'context-1', type: 'page', url: 'https://example.com/',
    }]);
  });

  it('should follow tabs that open, navigate and close after the connection', async () => {
    vi.spyOn(Logger, 'warning').mockImplementation(() => {});
    const {socket, client} = createConnectedClient();
    await client.connect();

    socket.receive({
      type: 'event',
      method: 'browsingContext.contextCreated',
      params: {
        context: 'context-2', url: 'about:blank', parent: null, children: null,
      },
    });
    socket.receive({
      type: 'event',
      method: 'browsingContext.contextCreated',
      params: {
        context: 'frame-1', url: 'about:blank', parent: 'context-2', children: null,
      },
    });
    socket.receive({
      type: 'event', method: 'browsingContext.navigationStarted', params: {context: 'context-2', navigation: 'navigation-1', url: 'https://example.org/'},
    });
    socket.receive({type: 'event', method: 'browsingContext.contextDestroyed', params: {context: 'context-1', url: 'https://example.com/', parent: null}});

    expect(client['targets']).toStrictEqual({'context-2': {id: 'context-2', type: 'page', url: 'https://example.org/'}});
  });

  it('should connect once, however often it is asked to', async () => {
    vi.spyOn(Logger, 'warning').mockImplementation(() => {});
    const {client, connect} = createConnectedClient();

    await Promise.all([client.connect(), client.connect()]);
    await client.getMetric(new nativeChromiumObservers.usedJsHeapSize(), 'onStop');

    expect(connect).toHaveBeenCalledTimes(1);
  });

  it('should read the endpoint from the log of Firefox when only the log path is configured', async () => {
    vi.spyOn(Logger, 'warning').mockImplementation(() => {});
    const folder = await mkdtemp(path.join(tmpdir(), 'firefox-log-'));
    const logPath = path.join(folder, 'firefox.log');
    await writeFile(logPath, 'Started\nWebDriver BiDi listening on ws://127.0.0.1:9222\n');
    const {client, connect} = createConnectedClient(acceptingFirefox, {logPath});

    await client.connect();
    await rm(folder, {recursive: true});

    expect(connect.mock.calls).toStrictEqual([[endpoint]]);
  });

  it.each([
    ['ws://127.0.0.1:9222', endpoint],
    ['ws://127.0.0.1:9222/', endpoint],
    [endpoint, endpoint],
    ['wss://firefox.example/bidi/session', 'wss://firefox.example/bidi/session'],
  ])('should open new sessions of %s on %s, as Firefox accepts session.new only there', async (configured, opened) => {
    vi.spyOn(Logger, 'warning').mockImplementation(() => {});
    const {client, connect} = createConnectedClient(acceptingFirefox, {endpoint: configured});

    await client.connect();

    expect(connect.mock.calls).toStrictEqual([[opened]]);
  });

  it('should close the connection when destroyed', async () => {
    vi.spyOn(Logger, 'warning').mockImplementation(() => {});
    const {socket, client} = createConnectedClient();
    await client.connect();

    await client.destroy();

    expect({closed: socket.close.mock.calls.length, targets: client['targets']}).toStrictEqual({closed: 1, targets: {}});
  });

  it.each([
    ['no endpoint is configured', {}, 'Error: No endpoint is configured in firefoxBidiEndpoint or firefoxBidiLogPath'],
    ['the endpoint is no WebSocket URL', {endpoint: 'http://127.0.0.1:9222'}, 'Error: http://127.0.0.1:9222 is no ws: or wss: URL'],
  ])('should warn once and measure via page.evaluate when %s', async (_case, options, reason) => {
    const warning = vi.spyOn(Logger, 'warning').mockImplementation(() => {});
    const {client, connect} = createConnectedClient(acceptingFirefox, options);

    await client.connect();
    await client.getMetric(new nativeChromiumObservers.networkActivity(), 'onStart');
    await client.getMetric(new nativeChromiumObservers.networkActivity(), 'onStop');

    expect({warnings: warning.mock.calls, connected: connect.mock.calls.length}).toStrictEqual({
      warnings: [
        ['Firefox is measured via page.evaluate, as WebDriver BiDi is not available', reason],
        ['Observer "networkActivity" needs the Chrome DevTools Protocol and is not supported in firefox'],
      ],
      connected: 0,
    });
  });

  it('should warn once and close every connection whose session Firefox refuses', async () => {
    const warning = vi.spyOn(Logger, 'warning').mockImplementation(() => {});
    const {client, socket} = createConnectedClient({});

    await expect(client.connect()).resolves.toBeUndefined();
    await client.getMetric(new nativeChromiumObservers.navigationTiming(), 'onStop');
    await client.getMetric(new nativeChromiumObservers.navigationTiming(), 'onStop');

    expect({warnings: warning.mock.calls, closed: socket.close.mock.calls.length}).toStrictEqual({
      warnings: [['Firefox is measured via page.evaluate, as WebDriver BiDi is not available', 'Error: session.new failed: unknown command: session.new is not answered']],
      closed: 3,
    });
  });

  it('should keep the pages measured via page.evaluate when Firefox refuses the session', async () => {
    vi.spyOn(Logger, 'warning').mockImplementation(() => {});
    const {client} = createConnectedClient({});
    client.addTarget({id: 'page-1', type: 'page', url: 'https://example.com'}, createEvaluateClient(async () => 1, 'firefox'));

    await client.connect();
    await client.connect();

    expect(client['targets']).toStrictEqual({'page-1': {id: 'page-1', type: 'page', url: 'https://example.com'}});
  });

  it('should warn once, drop its BiDi tabs and measure via page.evaluate when Firefox closes the connection', async () => {
    const warning = vi.spyOn(Logger, 'warning').mockImplementation(() => {});
    const {socket, client} = createConnectedClient();
    await client.connect();
    client.addTarget({id: 'page-1', type: 'page', url: 'https://example.com'}, createEvaluateClient(async () => 1, 'firefox'));

    socket.drop();
    await client.getMetric(new nativeChromiumObservers.networkActivity(), 'onStart');
    const stopped = await client.getMetric(new nativeChromiumObservers.networkActivity(), 'onStop');

    expect({warnings: warning.mock.calls, stopped}).toStrictEqual({
      warnings: [
        ['Firefox is measured via page.evaluate, as WebDriver BiDi is not available', 'Error: The BiDi endpoint closed the connection'],
        ['Observer "networkActivity" needs the Chrome DevTools Protocol and is not supported in firefox'],
      ],
      stopped: [{
        metric: {unsupported: 'networkActivity'}, id: 'page-1', type: 'page', url: 'https://example.com',
      }],
    });
  });

  it('should warn once when the endpoint does not open in time', async () => {
    const warning = vi.spyOn(Logger, 'warning').mockImplementation(() => {});
    const client = new FirefoxClient({
      endpoint, async connect() {
        throw new Error('The BiDi endpoint did not open within 5000 ms');
      },
    });

    await client.connect();
    await client.getMetric(new nativeChromiumObservers.navigationTiming(), 'onStop');

    expect(warning.mock.calls).toStrictEqual([['Firefox is measured via page.evaluate, as WebDriver BiDi is not available', 'Error: The BiDi endpoint did not open within 5000 ms']]);
  });

  it('should connect on a later measurement when Firefox was not listening yet, and warn only once', async () => {
    const warning = vi.spyOn(Logger, 'warning').mockImplementation(() => {});
    const socket = new WebSocketFixture();
    socket.answer(acceptingFirefox);
    const connect = vi.fn(async (_endpoint: string) => new BidiConnection(socket.socket));
    connect.mockRejectedValueOnce(new Error('The BiDi endpoint refused the connection'));
    connect.mockRejectedValueOnce(new Error('The BiDi endpoint refused the connection'));
    const client = new FirefoxClient({endpoint, connect});

    await client.connect();
    await client.connect();
    await client.connect();
    await client.connect();

    expect({connected: connect.mock.calls.length, targets: Object.keys(client['targets']), warnings: warning.mock.calls}).toStrictEqual({
      connected: 3,
      targets: ['context-1'],
      warnings: [['Firefox is measured via page.evaluate, as WebDriver BiDi is not available', 'Error: The BiDi endpoint refused the connection']],
    });
  });

  it('should warn once when the session is not answered in time', async () => {
    const warning = vi.spyOn(Logger, 'warning').mockImplementation(() => {});
    const socket = new WebSocketFixture();
    const client = new FirefoxClient({endpoint, connect: async () => new BidiConnection(socket.socket, 10)});

    await client.connect();

    expect(warning.mock.calls).toStrictEqual([['Firefox is measured via page.evaluate, as WebDriver BiDi is not available', 'Error: session.new failed: no response after 10 ms']]);
  });
});
