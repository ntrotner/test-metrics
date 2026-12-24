import {
  vi,
} from 'vitest';
import {
  type SnapshotSession,
} from './capture.interfaces';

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
  public send = vi.fn(async (method: string, _parameters?: unknown) => {
    if (method === 'HeapProfiler.takeHeapSnapshot') {
      this.emitChunks();
    }
  });

  private readonly listeners = new Set<ChunkListener>();

  constructor(private readonly chunks: string[] = []) {}

  /**
   * The fixture as the session it stands in for, to hand it to the capture
   */
  public get session(): SnapshotSession {
    return this as unknown as SnapshotSession;
  }

  private emitChunks(): void {
    for (const chunk of this.chunks) {
      for (const listener of this.listeners) {
        listener({chunk});
      }
    }
  }
}
