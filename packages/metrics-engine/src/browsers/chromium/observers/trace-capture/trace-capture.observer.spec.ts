import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import {
  type CDP,
} from '../../../../types/clients.interfaces';
import {
  nativeChromiumPlugins,
} from '../../plugins';
import {
  ChromiumCDPFixture,
} from '../../chromium.client.fixture';
import {
  nativeChromiumObservers,
} from '..';
import {
  defaultTraceCategories,
  screenshotTraceCategory,
} from './trace-capture.consts';

type TracingCompleteHandler = (event: {stream?: string; dataLossOccurred: boolean}) => void;

/**
 * `Tracing.tracingComplete` that emits the event on subscription, or never
 *
 * @param completesTrace whether the event is emitted
 * @param unsubscribe returned to the subscriber
 */
function tracingCompleteOf(completesTrace: boolean, unsubscribe: () => void) {
  return (handler: TracingCompleteHandler) => {
    if (completesTrace) {
      handler({stream: 'stream-1', dataLossOccurred: false});
    }

    return unsubscribe;
  };
}

describe('Trace capture observer', () => {
  let outputDir: string;
  let mockClient: ChromiumCDPFixture;
  let client: CDP.Client;

  /**
   * Emit `Tracing.tracingComplete` once tracing ended, and serve the chunks via `IO.read`
   */
  const completeWith = (chunks: Array<{data: string; base64Encoded?: boolean}>, dataLossOccurred = false) => {
    let handler: TracingCompleteHandler | undefined;
    mockClient.Tracing.tracingComplete.mockImplementation((callback: TracingCompleteHandler) => {
      handler = callback;
      return () => {
        handler = undefined;
      };
    });
    mockClient.Tracing.end.mockImplementation(async () => {
      setImmediate(() => handler?.({stream: 'stream-1', dataLossOccurred}));
      return {};
    });
    for (const [index, chunk] of chunks.entries()) {
      mockClient.IO.read.mockResolvedValueOnce({...chunk, eof: index === chunks.length - 1});
    }
  };

  beforeEach(() => {
    outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'trace-capture-'));
    mockClient = new ChromiumCDPFixture();
    client = mockClient.client;
  });

  afterEach(() => {
    vi.useRealTimers();
    fs.rmSync(outputDir, {recursive: true, force: true});
  });

  it('should start tracing with the DevTools categories as a gzip stream', async () => {
    const observer = new nativeChromiumObservers.traceCapture({outputDir});

    await observer.onStart({}, client);

    expect(observer.name).toStrictEqual('traceCapture');
    expect(observer.plugins).toStrictEqual([]);
    expect(mockClient.Tracing.start).toHaveBeenCalledWith({
      traceConfig: {includedCategories: defaultTraceCategories},
      transferMode: 'ReturnAsStream',
      streamFormat: 'json',
      streamCompression: 'gzip',
    });
  });

  it('should add the screenshot category and custom categories', async () => {
    const observer = new nativeChromiumObservers.traceCapture({
      outputDir, categories: ['devtools.timeline'], screenshots: true, compress: false,
    });

    await observer.onStart({}, client);

    expect(mockClient.Tracing.start).toHaveBeenCalledWith(expect.objectContaining({
      traceConfig: {includedCategories: ['devtools.timeline', screenshotTraceCategory]},
      streamCompression: 'none',
    }));
  });

  it('should write the gzip stream into a file and report it', async () => {
    const observer = new nativeChromiumObservers.traceCapture({outputDir});
    const trace = zlib.gzipSync(JSON.stringify({traceEvents: [{name: 'RunTask'}]}));
    completeWith([
      {data: trace.subarray(0, 10).toString('base64'), base64Encoded: true},
      {data: trace.subarray(10).toString('base64'), base64Encoded: true},
    ]);
    const accumulator: Record<string, string | number> = {};

    await observer.onStart({}, client);
    await observer.onStop(accumulator, client);

    expect(String(accumulator['traceFile'])).toMatch(/^.*trace-.*-1\.json\.gz$/);
    expect({
      size: accumulator['traceSizeBytes'],
      dataLoss: accumulator['traceDataLoss'],
      folder: path.dirname(String(accumulator['traceFile'])),
    }).toStrictEqual({
      size: trace.length,
      dataLoss: 0,
      folder: outputDir,
    });
    expect(JSON.parse(zlib.gunzipSync(fs.readFileSync(String(accumulator['traceFile']))).toString())).toStrictEqual({traceEvents: [{name: 'RunTask'}]});
    expect(mockClient.IO.read).toHaveBeenCalledTimes(2);
    expect(mockClient.IO.close).toHaveBeenCalledWith({handle: 'stream-1'});
  });

  it('should write plain json, create the folder and report data loss', async () => {
    const nestedDir = path.join(outputDir, 'nested');
    const observer = new nativeChromiumObservers.traceCapture({outputDir: nestedDir, compress: false, filePrefix: 'step'});
    completeWith([{data: '{"traceEvents":[]}'}], true);
    const accumulator: Record<string, string | number> = {};

    await observer.onStart({}, client);
    await observer.onStop(accumulator, client);

    expect(String(accumulator['traceFile'])).toMatch(/step-.*\.json$/);
    expect(fs.readFileSync(String(accumulator['traceFile']), 'utf8')).toStrictEqual('{"traceEvents":[]}');
    expect(accumulator['traceDataLoss']).toStrictEqual(1);
  });

  it('should reject a second start on the same target if the trace is not stopped in time', async () => {
    const observer = new nativeChromiumObservers.traceCapture({outputDir, startTimeoutInMilliseconds: 10});

    await observer.onStart({}, client);
    await expect(observer.onStart({}, client)).rejects.toThrow('Trace already running');

    const otherClient = new ChromiumCDPFixture().client;
    await expect(observer.onStart({}, otherClient)).resolves.toBeUndefined();
  });

  it('should start the next trace once the previous one stopped, without waiting for its file', async () => {
    const observer = new nativeChromiumObservers.traceCapture({outputDir, compress: false});
    completeWith([{data: '{"traceEvents":[]}'}]);
    let releaseRead = () => {};
    mockClient.IO.read.mockReset().mockImplementationOnce(async () => new Promise(resolve => {
      releaseRead = () => {
        resolve({data: '{"traceEvents":[]}', eof: true});
      };
    }));
    const accumulator: Record<string, string | number> = {};

    await observer.onStart({}, client);
    // The next step starts before the previous one stopped, as Playwright doesn't await the reporter
    const nextStart = observer.onStart({}, client);
    const stop = observer.onStop(accumulator, client);

    await expect(nextStart).resolves.toBeUndefined();
    expect(mockClient.Tracing.start).toHaveBeenCalledTimes(2);
    releaseRead();
    await stop;
    expect(accumulator['traceFile']).toBeDefined();
  });

  it('should fail the stop if Chrome never completes the trace', async () => {
    vi.useFakeTimers();
    try {
      const observer = new nativeChromiumObservers.traceCapture({outputDir});
      await observer.onStart({}, client);

      // The rejection is awaited while the timers run, so it never goes unhandled
      await Promise.all([
        expect(observer.onStop({}, client)).rejects.toThrow('Trace was not completed in time'),
        vi.advanceTimersByTimeAsync(30_000),
      ]);
      expect(mockClient.IO.read).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('should fail the stop at once and leave no timer or listener behind if tracing cannot be ended', async () => {
    vi.useFakeTimers();
    const unsubscribe = vi.fn();
    mockClient.Tracing.tracingComplete.mockReturnValue(unsubscribe);
    mockClient.Tracing.end.mockRejectedValueOnce(new Error('WebSocket is not open: readyState 3 (CLOSED)'));
    const observer = new nativeChromiumObservers.traceCapture({outputDir});
    await observer.onStart({}, client);

    await expect(observer.onStop({}, client)).rejects.toThrow('TraceCaptureObserver.onStop command failed: Error: WebSocket is not open');

    expect(vi.getTimerCount()).toBe(0);
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    // A completion timeout that is still running would reject unhandled here and fail the test run
    await vi.advanceTimersByTimeAsync(30_000);
    await expect(observer.onStart({}, client)).resolves.toBeUndefined();
  });

  it.each([
    {completion: 'never completes the trace', completesTrace: false},
    {completion: 'already completed the trace', completesTrace: true},
  ])('should fail the stop in time if Chrome never answers the end of the trace and $completion', async ({completesTrace}) => {
    vi.useFakeTimers();
    const {promise: ended, reject: rejectEnd} = Promise.withResolvers<never>();
    const unsubscribe = vi.fn();
    mockClient.Tracing.end.mockReturnValueOnce(ended);
    mockClient.Tracing.tracingComplete.mockImplementation(tracingCompleteOf(completesTrace, unsubscribe));
    const observer = new nativeChromiumObservers.traceCapture({outputDir});
    await observer.onStart({}, client);

    await Promise.all([
      expect(observer.onStop({}, client)).rejects.toThrow('TraceCaptureObserver.onStop command failed: Error: Trace was not completed in time'),
      vi.advanceTimersByTimeAsync(30_000),
    ]);

    expect(vi.getTimerCount()).toBe(0);
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    // The late answer must not go unhandled either, which would fail the test run
    rejectEnd(new Error('WebSocket connection closed'));
    await vi.advanceTimersByTimeAsync(0);
    await expect(observer.onStart({}, client)).resolves.toBeUndefined();
  });

  it('should fail the stop at once if the target disconnects after the trace completed but before its end is answered', async () => {
    vi.useFakeTimers();
    const unsubscribe = vi.fn();
    mockClient.Tracing.end.mockReturnValueOnce(Promise.withResolvers<never>().promise);
    mockClient.Tracing.tracingComplete.mockImplementation(tracingCompleteOf(true, unsubscribe));
    const observer = new nativeChromiumObservers.traceCapture({outputDir});
    await observer.onStart({}, client);

    const stop = observer.onStop({}, client);
    await vi.advanceTimersByTimeAsync(0);
    mockClient.disconnect();
    await expect(stop).rejects.toThrow('Target disconnected before the trace was completed');

    expect(vi.getTimerCount()).toBe(0);
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('should fail the stop at once if the target disconnects before Chrome completes the trace', async () => {
    vi.useFakeTimers();
    const observer = new nativeChromiumObservers.traceCapture({outputDir});
    await observer.onStart({}, client);

    const stop = observer.onStop({}, client);
    // Tracing.end() is answered before the connection closes
    await vi.advanceTimersByTimeAsync(0);
    mockClient.disconnect();
    await expect(stop).rejects.toThrow('Target disconnected before the trace was completed');

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should fail the stop at once if the target disconnected while the trace was running', async () => {
    vi.useFakeTimers();
    const observer = new nativeChromiumObservers.traceCapture({outputDir});
    await observer.onStart({}, client);
    mockClient.disconnect();

    await expect(observer.onStop({}, client)).rejects.toThrow('Target disconnected before the trace was completed');

    expect(vi.getTimerCount()).toBe(0);
  });

  it('should listen for the disconnect of a target once over several traces', async () => {
    const observer = new nativeChromiumObservers.traceCapture({outputDir, compress: false});
    completeWith([{data: '{"traceEvents":[]}'}]);

    await observer.onStart({}, client);
    await observer.onStop({}, client);
    await observer.onStart({}, client);
    const stop = observer.onStop({}, client);
    mockClient.disconnect();

    await expect(stop).rejects.toThrow('Target disconnected before the trace was completed');
    expect(mockClient.on).toHaveBeenCalledTimes(1);
  });

  it('should allow a new start after a failed start', async () => {
    const observer = new nativeChromiumObservers.traceCapture({outputDir});
    mockClient.Tracing.start.mockRejectedValueOnce(new Error('Tracing is already started'));

    await expect(observer.onStart({}, client)).rejects.toThrow('TraceCaptureObserver.onStart command failed');
    await expect(observer.onStart({}, client)).resolves.toBeUndefined();
  });

  it('should do nothing on stop without a running trace, and nothing on sampling', async () => {
    const observer = new nativeChromiumObservers.traceCapture({outputDir});
    const accumulator = {};

    await observer.onSampling(accumulator, client);
    await observer.onStop(accumulator, client);

    expect(accumulator).toStrictEqual({});
    expect(mockClient.Tracing.end).not.toHaveBeenCalled();
  });

  it('should fail the stop and release the target when reading the stream fails', async () => {
    const observer = new nativeChromiumObservers.traceCapture({outputDir});
    completeWith([]);
    mockClient.IO.read.mockRejectedValueOnce(new Error('Invalid stream handle'));
    const accumulator = {};

    await observer.onStart({}, client);
    await expect(observer.onStop(accumulator, client)).rejects.toThrow('TraceCaptureObserver.onStop command failed');

    expect(accumulator).toStrictEqual({});
    expect(mockClient.IO.close).toHaveBeenCalledWith({handle: 'stream-1'});
    await expect(observer.onStart({}, client)).resolves.toBeUndefined();
  });

  it('should add the garbage collection plugin on request', () => {
    const observer = new nativeChromiumObservers.traceCapture({outputDir, triggerGarbageCollectionOnObserve: true});

    expect(observer.plugins).toStrictEqual([nativeChromiumPlugins.heapGarbageCollectorPlugin]);
  });
});
