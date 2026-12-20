import {
  vi,
} from 'vitest';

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
