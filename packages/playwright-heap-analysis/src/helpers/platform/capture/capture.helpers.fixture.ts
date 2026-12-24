import {
  type CDPSession,
} from '@playwright/test';
import {
  vi,
} from 'vitest';

type ChunkListener = (event: {chunk: string}) => void;

// eslint-disable-next-line @typescript-eslint/naming-convention -- keeps the name of Playwright's CDPSession
export class CDPSessionFixture {
  public on = vi.fn((_event: string, listener: ChunkListener) => {
    this.listeners.add(listener);
  });

  public off = vi.fn((_event: string, listener: ChunkListener) => {
    this.listeners.delete(listener);
  });

  /**
   * Answers a snapshot command like Chromium: all chunks arrive before the command returns
   */
  public send = vi.fn(async (method: string, _parameters?: unknown): Promise<unknown> => {
    if (method === 'HeapProfiler.takeHeapSnapshot') {
      this.emitChunks();
    }

    return method === 'Browser.getVersion' ? {product: 'HeadlessChrome/145.0.7632.6', userAgent: 'agent'} : undefined;
  });

  public detach = vi.fn(async () => {});

  private readonly listeners = new Set<ChunkListener>();

  private readonly snapshots: string[][];

  /**
   * @param snapshots chunks of each snapshot, in the order they are taken
   */
  constructor(...snapshots: string[][]) {
    this.snapshots = snapshots;
  }

  /**
   * The fixture as the session it stands in for, to hand it to the code under test
   */
  public get session(): CDPSession {
    return this as unknown as CDPSession;
  }

  private emitChunks(): void {
    for (const chunk of this.snapshots.shift() ?? []) {
      for (const listener of this.listeners) {
        listener({chunk});
      }
    }
  }
}
