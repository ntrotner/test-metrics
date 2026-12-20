import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  WebSocketFixture,
} from '../../platform/bidi-connection/bidi-connection.fixture';
import {
  BidiConnection,
} from '../../platform/bidi-connection';
import {
  emptyBidiNetworkState,
  translateBidiNetworkEvent,
} from '../bidi-network';
import {
  createBidiSession,
} from '.';

const noTimings = {
  timeOrigin: 0, requestTime: 0, redirectStart: 0, redirectEnd: 0, fetchStart: 0, dnsStart: 0, dnsEnd: 0,
  connectStart: 0, connectEnd: 0, tlsStart: 0, requestStart: 0, responseStart: 0, responseEnd: 0,
};

/**
 * Parameters of `network.beforeRequestSent` as Firefox sends them
 */
function bidiRequest(requestId: string, url: string, destination: string) {
  return {
    context: 'context-1',
    isBlocked: false,
    navigation: null,
    redirectCount: 0,
    timestamp: 1_766_000_000_000,
    request: {
      request: requestId, url, method: 'GET', headers: [], cookies: [], headersSize: 0, bodySize: null, destination, initiatorType: null, timings: noTimings,
    },
  };
}

/**
 * Session over a connection to a fake socket, in the browsing context `context-1`
 */
function createSession() {
  const socket = new WebSocketFixture();
  const session = createBidiSession(new BidiConnection(socket.socket), 'context-1');
  return {socket, session};
}

describe('createBidiSession', () => {
  it('should reject a CDP method that BiDi has no command for', async () => {
    const {socket, session} = createSession();

    await expect(session.send('HeapProfiler.takeHeapSnapshot')).rejects.toThrow('HeapProfiler.takeHeapSnapshot is not available in firefox');
    expect(socket.sentCommands()).toStrictEqual([]);
  });

  it('should subscribe the four network events of the browsing context on Network.enable', async () => {
    const {socket, session} = createSession();

    const enabled = session.send('Network.enable');
    socket.receive({type: 'success', id: 1, result: {subscription: 'subscription-1'}});

    expect({result: await enabled, commands: socket.sentCommands()}).toStrictEqual({
      result: {},
      commands: [{
        id: 1,
        method: 'session.subscribe',
        params: {
          events: ['network.beforeRequestSent', 'network.responseStarted', 'network.responseCompleted', 'network.fetchError'],
          contexts: ['context-1'],
        },
      }],
    });
  });

  it('should evaluate in the browsing context and return the value by value, as CDP does', async () => {
    const {socket, session} = createSession();

    const evaluated = session.send('Runtime.evaluate', {expression: '({a: 1})', returnByValue: true});
    socket.receive({type: 'success', id: 1, result: {type: 'success', realm: 'realm-1', result: {type: 'string', value: '{"a":1,"b":[null]}'}}});

    expect({result: await evaluated, commands: socket.sentCommands()}).toStrictEqual({
      result: {result: {type: 'object', value: {a: 1, b: [null]}}},
      commands: [{
        id: 1,
        method: 'script.evaluate',
        params: {
          expression: '(async () => JSON.stringify(await (({a: 1}))))()',
          target: {context: 'context-1'},
          awaitPromise: true,
          resultOwnership: 'none',
        },
      }],
    });
  });

  it('should return an undefined value as CDP does', async () => {
    const {socket, session} = createSession();

    const evaluated = session.send('Runtime.evaluate', {expression: 'undefined'});
    socket.receive({type: 'success', id: 1, result: {type: 'success', realm: 'realm-1', result: {type: 'undefined'}}});

    expect(await evaluated).toStrictEqual({result: {type: 'undefined', value: undefined}});
  });

  it('should return an exception thrown in the page as exception details', async () => {
    const {socket, session} = createSession();

    const evaluated = session.send('Runtime.evaluate', {expression: 'missing()'});
    socket.receive({
      type: 'success',
      id: 1,
      result: {
        type: 'exception', realm: 'realm-1', exceptionDetails: {text: 'ReferenceError: missing is not defined', lineNumber: 0, columnNumber: 0},
      },
    });

    expect(await evaluated).toStrictEqual({
      result: {type: 'object', subtype: 'error'},
      exceptionDetails: {text: 'ReferenceError: missing is not defined'},
    });
  });

  it('should reject an evaluation whose result BiDi does not describe', async () => {
    const {socket, session} = createSession();

    const evaluated = session.send('Runtime.evaluate', {expression: '1'});
    socket.receive({type: 'success', id: 1, result: {type: 'unknown'}});

    await expect(evaluated).rejects.toThrow('script.evaluate returned a malformed result');
  });

  it('should emit the translated CDP event of each BiDi network event, carrying the state of the events before', () => {
    const {socket, session} = createSession();
    const document = bidiRequest('1', 'https://shop.com/', 'document');
    const script = bidiRequest('2', 'https://shop.com/app.js', 'script');
    const requests: unknown[] = [];
    session.on('Network.requestWillBeSent', parameters => requests.push(parameters));

    socket.receive({type: 'event', method: 'network.beforeRequestSent', params: document});
    socket.receive({type: 'event', method: 'network.beforeRequestSent', params: script});

    const first = translateBidiNetworkEvent('network.beforeRequestSent', document, emptyBidiNetworkState);
    const second = translateBidiNetworkEvent('network.beforeRequestSent', script, first.state);
    expect(requests).toStrictEqual([first.event?.parameters, second.event?.parameters]);
  });

  it('should stop emitting to a listener that was removed', () => {
    const {socket, session} = createSession();
    const requests: unknown[] = [];
    const listener = (parameters: unknown) => requests.push(parameters);
    session.on('Network.requestWillBeSent', listener);
    session.off('Network.requestWillBeSent', listener);

    socket.receive({type: 'event', method: 'network.beforeRequestSent', params: bidiRequest('1', 'https://shop.com/', 'document')});

    expect(requests).toStrictEqual([]);
  });

  it('should emit only the network events of its own browsing context', () => {
    const socket = new WebSocketFixture();
    const connection = new BidiConnection(socket.socket);
    const session = createBidiSession(connection, 'context-1');
    createBidiSession(connection, 'context-2');
    const requests: unknown[] = [];
    session.on('Network.requestWillBeSent', parameters => requests.push(parameters));

    socket.receive({type: 'event', method: 'network.beforeRequestSent', params: {...bidiRequest('1', 'https://shop.com/', 'document'), context: 'context-2'}});

    expect(requests).toStrictEqual([]);
  });
});
