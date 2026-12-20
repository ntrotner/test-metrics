import {
  createHash,
} from 'node:crypto';
import {
  createServer,
  type Server,
} from 'node:http';
import {
  type Socket,
} from 'node:net';
import {
  vi,
} from 'vitest';

/**
 * GUID that RFC 6455 appends to the key of the client to accept a WebSocket handshake
 */
const webSocketGuid = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

export class WebSocketFixture {
  public send = vi.fn<(frame: string) => void>();
  public close = vi.fn(() => {
    this.dispatch('close', new Event('close'));
  });

  private readonly listeners = new Map<string, Array<(event: Event) => void>>();

  /**
   * The fixture as the WebSocket it stands in for, to hand it to a BiDi connection
   */
  public get socket(): WebSocket {
    return this as unknown as WebSocket;
  }

  // fallow-ignore-next-line unused-class-member -- BidiConnection calls it through the WebSocket type
  public addEventListener(type: string, listener: (event: Event) => void): void {
    this.listeners.set(type, [...this.listeners.get(type) ?? [], listener]);
  }

  /**
   * Commands the connection sent, parsed from the JSON frames
   */
  public sentCommands(): unknown[] {
    return this.send.mock.calls.map(([frame]): unknown => JSON.parse(frame));
  }

  /**
   * Answers every command sent from now on with the result of its method, and with an error for any other method
   *
   * @param results result of the browser per BiDi method
   */
  public answer(results: Record<string, unknown>): void {
    this.send.mockImplementation(frame => {
      const command: unknown = JSON.parse(frame);
      if (typeof command !== 'object' || command === null || !('id' in command) || !('method' in command) || typeof command.method !== 'string') {
        return;
      }

      const result = results[command.method];
      this.receive(result === undefined
        ? {
          type: 'error', id: command.id, error: 'unknown command', message: `${command.method} is not answered`,
        }
        : {type: 'success', id: command.id, result});
    });
  }

  /**
   * Delivers a frame from the browser as a JSON message
   *
   * @param message the BiDi message the browser sends
   */
  public receive(message: unknown): void {
    this.dispatch('message', new MessageEvent('message', {data: JSON.stringify(message)}));
  }

  /**
   * Delivers a raw frame that is not JSON
   *
   * @param frame the text of the frame
   */
  public receiveRaw(frame: string): void {
    this.dispatch('message', new MessageEvent('message', {data: frame}));
  }

  public open(): void {
    this.dispatch('open', new Event('open'));
  }

  public fail(): void {
    this.dispatch('error', new Event('error'));
  }

  public drop(): void {
    this.dispatch('close', new Event('close'));
  }

  private dispatch(type: string, event: Event): void {
    for (const listener of this.listeners.get(type) ?? []) {
      listener(event);
    }
  }
}

/**
 * Frame of RFC 6455 from the server, unmasked and unfragmented, with a payload below 64 KiB
 *
 * @param opcode 1 for text, 8 for close
 * @param payload content of the frame
 */
function encodeFrame(opcode: number, payload: Uint8Array): Uint8Array {
  const header = payload.length < 126 ? [128 + opcode, payload.length] : [128 + opcode, 126, Math.floor(payload.length / 256), payload.length % 256];
  const frame = new Uint8Array(header.length + payload.length);
  frame.set(header);
  frame.set(payload, header.length);
  return frame;
}

/**
 * Bytes of two chunks of the stream in order
 *
 * @param first bytes received earlier
 * @param second bytes received now
 */
function concatBytes(first: Uint8Array, second: Uint8Array): Uint8Array {
  const bytes = new Uint8Array(first.length + second.length);
  bytes.set(first);
  bytes.set(second, first.length);
  return bytes;
}

/**
 * Frames of RFC 6455 the client sent, which are always masked; returns the frames and the bytes of an incomplete one
 *
 * @param bytes bytes received so far
 */
function decodeFrames(bytes: Uint8Array): {frames: Array<{opcode: number; payload: Uint8Array}>; rest: Uint8Array} {
  const frames: Array<{opcode: number; payload: Uint8Array}> = [];
  let offset = 0;
  while (bytes.length - offset >= 2) {
    const opcode = bytes[offset]! % 16;
    const shortLength = bytes[offset + 1]! % 128;
    const lengthBytes = shortLength === 126 ? 2 : 0;
    const length = lengthBytes === 2 ? (bytes[offset + 2]! * 256) + bytes[offset + 3]! : shortLength;
    const maskStart = offset + 2 + lengthBytes;
    const end = maskStart + 4 + length;
    if (Number.isNaN(length) || bytes.length < end) {
      break;
    }

    const mask = bytes.subarray(maskStart, maskStart + 4);
    // eslint-disable-next-line no-bitwise -- RFC 6455 unmasks the payload by XOR with the key
    const payload = bytes.subarray(maskStart + 4, end).map((byte, index) => byte ^ mask[index % 4]!);
    frames.push({opcode, payload});
    offset = end;
  }

  return {frames, rest: bytes.slice(offset)};
}

/**
 * WebDriver BiDi endpoint on a local HTTP server, which accepts WebSockets and answers each command with the result of its method
 */
export class BidiEndpointFixture {
  /**
   * Commands the endpoint received, parsed from the JSON frames
   */
  public readonly commands: unknown[] = [];

  /**
   * Paths of the WebSocket upgrades the endpoint accepted
   */
  public readonly paths: string[] = [];

  private readonly server: Server;
  private readonly sockets = new Set<Socket>();

  /**
   * @param results result per BiDi method; any other method gets an `unknown command` error
   */
  constructor(private readonly results: Record<string, unknown>) {
    this.server = createServer();
    this.server.on('upgrade', (request, socket: Socket) => {
      this.accept(request.url ?? '', request.headers['sec-websocket-key'] ?? '', socket);
    });
  }

  /**
   * Listens on a free port of the loopback interface and resolves with the `ws:` URL of the endpoint, without a path
   */
  public async listen(): Promise<string> {
    await new Promise<void>(resolve => {
      this.server.listen(0, '127.0.0.1', resolve);
    });
    const address = this.server.address();
    if (address === null || typeof address === 'string') {
      throw new Error('The BiDi endpoint fixture listens on no TCP port');
    }

    return `ws://127.0.0.1:${address.port}`;
  }

  /**
   * Drops every connection and stops listening
   */
  public async close(): Promise<void> {
    for (const socket of this.sockets) {
      socket.destroy();
    }

    await new Promise<void>(resolve => {
      this.server.close(() => {
        resolve();
      });
    });
  }

  private accept(path: string, key: string, socket: Socket): void {
    this.paths.push(path);
    this.sockets.add(socket);
    socket.on('close', () => this.sockets.delete(socket));
    const accept = createHash('sha1').update(key + webSocketGuid).digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);

    let pending: Uint8Array = new Uint8Array(0);
    socket.on('data', (chunk: Uint8Array) => {
      const {frames, rest} = decodeFrames(concatBytes(pending, chunk));
      pending = rest;
      for (const frame of frames) {
        this.receive(socket, frame.opcode, frame.payload);
      }
    });
  }

  private receive(socket: Socket, opcode: number, payload: Uint8Array): void {
    if (opcode === 8) {
      socket.end(encodeFrame(8, payload));
      return;
    }

    const command: unknown = JSON.parse(new TextDecoder().decode(payload));
    this.commands.push(command);
    if (typeof command !== 'object' || command === null || !('id' in command) || !('method' in command) || typeof command.method !== 'string') {
      return;
    }

    const result = this.results[command.method];
    const answer = result === undefined
      ? {
        type: 'error', id: command.id, error: 'unknown command', message: `${command.method} is not answered`,
      }
      : {type: 'success', id: command.id, result};
    socket.write(encodeFrame(1, new TextEncoder().encode(JSON.stringify(answer))));
  }
}
