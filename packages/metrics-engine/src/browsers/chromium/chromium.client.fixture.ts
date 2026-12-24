/* eslint-disable @typescript-eslint/naming-convention -- mirrors the domains of the CDP client */
import {
  vi,
} from 'vitest';
import type CDP from 'chrome-remote-interface';

/**
 * Callback of a raw CDP command: `error` is true if the command failed
 */
export type SendCallback = (error: boolean, response?: unknown) => void;

export class ChromiumCDPFixture {
  public send = vi.fn();

  public on = vi.fn<(event: string, listener: () => void) => void>();

  public HeapProfiler = {
    addHeapSnapshotChunk: vi.fn(),
    takeHeapSnapshot: vi.fn().mockReturnValue(Promise.resolve(true)),
    reportHeapSnapshotProgress: vi.fn().mockReturnValue(() => {}),
    startSampling: vi.fn().mockReturnValue(Promise.resolve({})),
    stopSampling: vi.fn().mockReturnValue(Promise.resolve({profile: {}})),
    startTrackingHeapObjects: vi.fn().mockReturnValue(Promise.resolve({})),
    stopTrackingHeapObjects: vi.fn().mockReturnValue(Promise.resolve({})),
  };

  public Profiler = {
    setSamplingInterval: vi.fn().mockReturnValue(Promise.resolve({})),
    start: vi.fn().mockReturnValue(Promise.resolve({})),
    stop: vi.fn().mockReturnValue(Promise.resolve({profile: {nodes: [], startTime: 0, endTime: 0}})),
    startPreciseCoverage: vi.fn().mockReturnValue(Promise.resolve({timestamp: 0})),
    takePreciseCoverage: vi.fn().mockReturnValue(Promise.resolve({result: []})),
    stopPreciseCoverage: vi.fn().mockReturnValue(Promise.resolve({})),
    disable: vi.fn().mockReturnValue(Promise.resolve({})),
  };

  public CSS = {
    styleSheetAdded: vi.fn().mockReturnValue(() => {}),
    styleSheetRemoved: vi.fn().mockReturnValue(() => {}),
    getStyleSheetText: vi.fn().mockReturnValue(Promise.resolve({text: ''})),
    startRuleUsageTracking: vi.fn().mockReturnValue(Promise.resolve({})),
    stopRuleUsageTracking: vi.fn().mockReturnValue(Promise.resolve({ruleUsage: []})),
  };

  public Debugger = {
    enable: vi.fn().mockReturnValue(Promise.resolve({debuggerId: ''})),
    getScriptSource: vi.fn().mockReturnValue(Promise.resolve({scriptSource: ''})),
  };

  public Performance = {
    getMetrics: vi.fn().mockReturnValue(Promise.resolve({metrics: []})),
  };

  public Network = {
    requestWillBeSent: vi.fn().mockReturnValue(() => {}),
    responseReceived: vi.fn().mockReturnValue(() => {}),
    loadingFinished: vi.fn().mockReturnValue(() => {}),
    loadingFailed: vi.fn().mockReturnValue(() => {}),
  };

  public Runtime = {
    consoleAPICalled: vi.fn().mockReturnValue(() => {}),
    exceptionThrown: vi.fn().mockReturnValue(() => {}),
  };

  public Page = {
    frameNavigated: vi.fn().mockReturnValue(() => {}),
    enable: vi.fn().mockReturnValue(Promise.resolve({})),
    addScriptToEvaluateOnNewDocument: vi.fn().mockReturnValue(Promise.resolve({identifier: '1'})),
  };

  public Tracing = {
    start: vi.fn().mockReturnValue(Promise.resolve({})),
    end: vi.fn().mockReturnValue(Promise.resolve({})),
    tracingComplete: vi.fn().mockReturnValue(() => {}),
  };

  public IO = {
    read: vi.fn().mockReturnValue(Promise.resolve({data: '', eof: true})),
    close: vi.fn().mockReturnValue(Promise.resolve({})),
  };

  /**
   * Call the listeners of `disconnect`, like the client does when its connection closes
   */
  public disconnect(): void {
    for (const [event, listener] of this.on.mock.calls) {
      if (event === 'disconnect') {
        listener();
      }
    }
  }

  /**
   * The fixture as the CDP client it stands in for, to pass it to an observer or plugin
   */
  public get client(): CDP.Client {
    return this as unknown as CDP.Client;
  }
}
