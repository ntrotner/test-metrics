import {
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import {
  Logger,
} from '@test-metrics/core';
import {
  WebSocketFixture,
} from './bidi-connection.fixture';
import {
  BidiConnection,
} from '.';

describe('BidiConnection', () => {
  it('should resolve each command with the result of the response carrying its id', async () => {
    const socket = new WebSocketFixture();
    const connection = new BidiConnection(socket.socket);

    const first = connection.send('session.new', {capabilities: {}});
    const second = connection.send('browsingContext.getTree', {});
    socket.receive({type: 'success', id: 2, result: {contexts: []}});
    socket.receive({type: 'success', id: 1, result: {sessionId: 'session'}});

    expect({
      results: await Promise.all([first, second]),
      commands: socket.sentCommands(),
    }).toStrictEqual({
      results: [{sessionId: 'session'}, {contexts: []}],
      commands: [
        {id: 1, method: 'session.new', params: {capabilities: {}}},
        {id: 2, method: 'browsingContext.getTree', params: {}},
      ],
    });
  });

  it('should reject a command with the error and message of its error response', async () => {
    const socket = new WebSocketFixture();
    const connection = new BidiConnection(socket.socket);

    const command = connection.send('session.new', {capabilities: {}});
    socket.receive({
      type: 'error', id: 1, error: 'session not created', message: 'Maximum number of active sessions',
    });

    await expect(command).rejects.toThrow('session.new failed: session not created: Maximum number of active sessions');
  });

  it('should pass the params of an event to the listeners of its method only', () => {
    const socket = new WebSocketFixture();
    const connection = new BidiConnection(socket.socket);
    const started = vi.fn();
    const completed = vi.fn();
    connection.on('network.responseStarted', started);
    connection.on('network.responseCompleted', completed);

    socket.receive({type: 'event', method: 'network.responseStarted', params: {request: {request: '7'}}});

    expect({started: started.mock.calls, completed: completed.mock.calls}).toStrictEqual({
      started: [[{request: {request: '7'}}]],
      completed: [],
    });
  });

  it('should log a listener that throws and still call the other listeners of the event', () => {
    const warning = vi.spyOn(Logger, 'warning').mockImplementation(() => {});
    const socket = new WebSocketFixture();
    const connection = new BidiConnection(socket.socket);
    const next = vi.fn();
    connection.on('network.responseStarted', () => {
      throw new Error('listener failed');
    });
    connection.on('network.responseStarted', next);

    socket.receive({type: 'event', method: 'network.responseStarted', params: {request: {request: '7'}}});

    expect({next: next.mock.calls, warnings: warning.mock.calls}).toStrictEqual({
      next: [[{request: {request: '7'}}]],
      warnings: [['A listener of the BiDi event network.responseStarted failed', new Error('listener failed')]],
    });
    warning.mockRestore();
  });

  it('should reject pending commands when the browser closes the socket', async () => {
    const socket = new WebSocketFixture();
    const connection = new BidiConnection(socket.socket);

    const command = connection.send('session.subscribe', {events: ['network']});
    socket.drop();

    await expect(command).rejects.toThrow('session.subscribe failed: the BiDi connection closed');
  });

  it('should tell the close listeners when the browser closes the socket, but not when the connection closes it', () => {
    const dropped = new WebSocketFixture();
    const closed = new WebSocketFixture();
    const droppedListener = vi.fn();
    const closedListener = vi.fn();
    new BidiConnection(dropped.socket).onClose(droppedListener);
    const connection = new BidiConnection(closed.socket);
    connection.onClose(closedListener);

    dropped.drop();
    dropped.drop();
    connection.close();

    expect({dropped: droppedListener.mock.calls, closed: closedListener.mock.calls}).toStrictEqual({dropped: [[]], closed: []});
  });

  it('should close the socket once and reject pending and later commands on close', async () => {
    const socket = new WebSocketFixture();
    const connection = new BidiConnection(socket.socket);

    const pending = connection.send('session.end', {});
    connection.close();
    connection.close();

    await expect(pending).rejects.toThrow('session.end failed: the BiDi connection closed');
    await expect(connection.send('script.evaluate', {})).rejects.toThrow('script.evaluate failed: the BiDi connection closed');
    expect({closes: socket.close.mock.calls.length, sent: socket.send.mock.calls.length}).toStrictEqual({closes: 1, sent: 1});
  });

  it('should reject a command the browser does not answer within the command timeout', async () => {
    vi.useFakeTimers();
    const socket = new WebSocketFixture();
    const connection = new BidiConnection(socket.socket, 1000);

    const command = connection.send('script.evaluate', {expression: '1'});
    const settled = Promise.allSettled([command]);
    await vi.advanceTimersByTimeAsync(1000);
    socket.receive({type: 'success', id: 1, result: {}});
    await settled;

    await expect(command).rejects.toThrow('script.evaluate failed: no response after 1000 ms');
    vi.useRealTimers();
  });

  it('should log a frame that is not JSON or an error without id and keep serving commands', async () => {
    const warning = vi.spyOn(Logger, 'warning').mockImplementation(() => {});
    const socket = new WebSocketFixture();
    const connection = new BidiConnection(socket.socket);

    const command = connection.send('session.status', {});
    socket.receiveRaw('not json');
    socket.receive({
      type: 'error', id: null, error: 'invalid argument', message: 'Expected "id" to be a number',
    });
    socket.receive({type: 'success', id: 1, result: {ready: false}});

    await expect(command).resolves.toStrictEqual({ready: false});
    expect(warning.mock.calls).toStrictEqual([
      ['Ignored a malformed BiDi message', 'not json'],
      ['BiDi rejected a command it could not read', 'invalid argument: Expected "id" to be a number'],
    ]);
    warning.mockRestore();
  });

  it('should resolve a connection that sends once the socket opens', async () => {
    const socket = new WebSocketFixture();

    const opening = BidiConnection.open(socket.socket, 1000);
    socket.open();
    const connection = await opening;
    const command = connection.send('session.status', {});
    socket.receive({type: 'success', id: 1, result: {ready: true}});

    await expect(command).resolves.toStrictEqual({ready: true});
  });

  it('should reject and close a socket that fails to open', async () => {
    const socket = new WebSocketFixture();

    const opening = BidiConnection.open(socket.socket, 1000);
    socket.fail();

    await expect(opening).rejects.toThrow('The BiDi endpoint refused the connection');
    expect(socket.close.mock.calls).toStrictEqual([[]]);
  });

  it('should reject and close a socket that does not open within the timeout', async () => {
    vi.useFakeTimers();
    const socket = new WebSocketFixture();

    const opening = BidiConnection.open(socket.socket, 1000);
    const settled = Promise.allSettled([opening]);
    await vi.advanceTimersByTimeAsync(1000);
    socket.open();
    await settled;

    await expect(opening).rejects.toThrow('The BiDi endpoint did not open within 1000 ms');
    expect(socket.close.mock.calls).toStrictEqual([[]]);
    vi.useRealTimers();
  });
});
