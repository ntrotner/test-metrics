import {
  Logger,
} from '@test-metrics/core';
import {
  bidiCommandTimeout,
  bidiConnectTimeout,
} from './bidi-connection.consts';
import {
  isBidiError,
  isBidiEvent,
  isBidiSuccess,
} from './bidi-connection.guards';
import {
  type BidiEventListener,
  type PendingBidiCommand,
} from './bidi-connection.interfaces';

/**
 * Message of a text frame, `undefined` for a binary frame or text that is not JSON
 *
 * @param frame data of a message event of the WebSocket
 */
function parseFrame(frame: unknown): unknown {
  if (typeof frame !== 'string') {
    return undefined;
  }

  try {
    return JSON.parse(frame);
  } catch {
    // The caller logs the frame as malformed, which is all a frame that is not JSON can tell
    return undefined;
  }
}

/**
 * WebDriver BiDi connection over a WebSocket, which matches each response to its command by id
 */
export class BidiConnection {
  /**
   * Connection over the socket once it opens; rejects and closes the socket when it fails or does not open in time
   *
   * @param socket WebSocket just created for the BiDi endpoint
   * @param timeout milliseconds to wait for the socket to open
   */
  public static async open(socket: WebSocket, timeout = bidiConnectTimeout): Promise<BidiConnection> {
    return new Promise((resolve, reject) => {
      let settled = false;
      const fail = (reason: string): void => {
        if (settled) {
          return;
        }

        settled = true;
        clearTimeout(timer);
        reject(new Error(reason));
        socket.close();
      };

      const timer = setTimeout(() => {
        fail(`The BiDi endpoint did not open within ${timeout} ms`);
      }, timeout);
      socket.addEventListener('error', () => {
        fail('The BiDi endpoint refused the connection');
      });
      socket.addEventListener('close', () => {
        fail('The BiDi endpoint closed the connection');
      });
      socket.addEventListener('open', () => {
        if (settled) {
          return;
        }

        settled = true;
        clearTimeout(timer);
        resolve(new BidiConnection(socket));
      });
    });
  }

  private nextId = 1;
  private closed = false;
  private readonly pending = new Map<number, PendingBidiCommand>();
  private readonly listeners = new Map<string, BidiEventListener[]>();
  private readonly closeListeners: Array<() => void> = [];

  /**
   * @param socket WebSocket to the BiDi endpoint of the browser
   * @param commandTimeout milliseconds a command waits for its response before it rejects
   */
  constructor(private readonly socket: WebSocket, private readonly commandTimeout = bidiCommandTimeout) {
    socket.addEventListener('message', event => {
      this.receive(event.data);
    });
    socket.addEventListener('close', () => {
      if (this.closed) {
        return;
      }

      this.rejectAll();
      for (const listener of this.closeListeners) {
        listener();
      }
    });
  }

  /**
   * Sends a command and resolves with the result of the browser's response
   *
   * @param method BiDi command, e.g. `session.new`
   * @param parameters params of the command
   */
  public async send(method: string, parameters: Record<string, unknown>): Promise<unknown> {
    if (this.closed) {
      throw new Error(`${method} failed: the BiDi connection closed`);
    }

    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.take(id)?.reject(new Error(`${method} failed: no response after ${this.commandTimeout} ms`));
      }, this.commandTimeout);
      this.pending.set(id, {
        method, timer, resolve, reject,
      });
      this.socket.send(JSON.stringify({id, method, params: parameters}));
    });
  }

  /**
   * Calls the listener with the params of every event of the method, which the session has to subscribe to first
   *
   * @param method BiDi event, e.g. `network.beforeRequestSent`
   * @param listener receives the params of each event
   */
  public on(method: string, listener: BidiEventListener): void {
    this.listeners.set(method, [...this.listeners.get(method) ?? [], listener]);
  }

  /**
   * Calls the listener once the browser closes the socket, not when `close()` does, so its owner can stop using the connection
   *
   * @param listener called without arguments after the pending commands are rejected
   */
  public onClose(listener: () => void): void {
    this.closeListeners.push(listener);
  }

  /**
   * Closes the socket and rejects every command still waiting for its response; later calls do nothing
   */
  public close(): void {
    if (this.closed) {
      return;
    }

    this.rejectAll();
    this.socket.close();
  }

  private rejectAll(): void {
    this.closed = true;
    for (const id of this.pending.keys()) {
      const command = this.take(id);
      command?.reject(new Error(`${command.method} failed: the BiDi connection closed`));
    }
  }

  /**
   * Removes a pending command and stops its timeout, so it settles once
   *
   * @param id id of the command
   */
  private take(id: number): PendingBidiCommand | undefined {
    const command = this.pending.get(id);
    if (command !== undefined) {
      clearTimeout(command.timer);
      this.pending.delete(id);
    }

    return command;
  }

  /**
   * Calls the listeners of an event one by one; a listener that throws is logged, as the throw would leave the
   * WebSocket's message handler as an uncaught exception and skip the other listeners
   *
   * @param method BiDi event the browser sent
   * @param parameters params of the event
   */
  private dispatch(method: string, parameters: unknown): void {
    for (const listener of this.listeners.get(method) ?? []) {
      try {
        listener(parameters);
      } catch (error) {
        Logger.warning(`A listener of the BiDi event ${method} failed`, error);
      }
    }
  }

  private receive(frame: unknown): void {
    const message = parseFrame(frame);
    if (isBidiSuccess(message)) {
      this.take(message.id)?.resolve(message.result);
      return;
    }

    if (isBidiEvent(message)) {
      this.dispatch(message.method, message.params);
      return;
    }

    if (!isBidiError(message)) {
      Logger.warning('Ignored a malformed BiDi message', frame);
      return;
    }

    if (message.id === null) {
      Logger.warning('BiDi rejected a command it could not read', `${message.error}: ${message.message}`);
      return;
    }

    const command = this.take(message.id);
    command?.reject(new Error(`${command.method} failed: ${message.error}: ${message.message}`));
  }
}
