import {
  Buffer,
} from 'node:buffer';
import fs from 'node:fs';
import path from 'node:path';
import type CDP from 'chrome-remote-interface';
import type Protocol from 'devtools-protocol/types/protocol';
import {
  type Metric,
  assignConfig,
  enhanceGarbageCollectionPlugin,
} from '@test-metrics/core';
import {
  type ChromiumMetricObserver,
} from '../../../../types/observers.interfaces';
import {
  nativeChromiumPlugins,
} from '../../plugins';
import {
  defaultTraceCategories,
  screenshotTraceCategory,
  tracingCompleteTimeoutInMilliseconds,
} from './trace-capture.consts';
import {
  type TraceCaptureObserverOptions,
  type RunningTrace,
  type TraceCaptureResult,
} from './trace-capture.interfaces';

/**
 * Records a Chrome trace between start and stop and writes it into a file,
 * which can be loaded in the DevTools Performance panel.
 */
export class TraceCaptureObserver implements ChromiumMetricObserver {
  public readonly name = 'traceCapture';
  public readonly plugins = [];

  private readonly options: TraceCaptureObserverOptions = {
    triggerGarbageCollectionOnObserve: false,
    outputDir: './traces',
    filePrefix: 'trace',
    categories: defaultTraceCategories,
    screenshots: false,
    compress: true,
    startTimeoutInMilliseconds: 5000,
  };

  /**
   * Traces that have not ended yet. Tracing is started per target, so the state is kept per client.
   */
  private readonly runningTraces = new WeakMap<CDP.Client, RunningTrace>();

  /**
   * Clients whose disconnect is already listened to. A client in fixture mode cannot remove listeners,
   * so there is one per client instead of one per trace.
   */
  private readonly watchedClients = new WeakSet<CDP.Client>();

  /**
   * Counter to keep file names unique within the same millisecond
   */
  private fileCounter = 0;

  constructor(options?: Partial<TraceCaptureObserverOptions>) {
    assignConfig(this.options, options);
    enhanceGarbageCollectionPlugin(nativeChromiumPlugins.heapGarbageCollectorPlugin, this, this.options);
  }

  /**
   * @inheritdoc
   */
  public async onStart(_accumulator: Metric, developmentTools: CDP.Client): Promise<void> {
    await this.waitForPreviousTrace(developmentTools);
    if (this.runningTraces.has(developmentTools)) {
      throw new Error('TraceCaptureObserver.onStart command failed: Trace already running');
    }

    const {promise: ended, resolve: markEnded} = Promise.withResolvers<void>();
    const {promise: disconnected, resolve: markDisconnected} = Promise.withResolvers<void>();
    const runningTrace: RunningTrace = {
      ended, markEnded, disconnected, markDisconnected,
    };
    this.runningTraces.set(developmentTools, runningTrace);
    this.watchDisconnect(developmentTools);
    try {
      await developmentTools.Tracing.start({
        traceConfig: {includedCategories: this.getCategories()},
        transferMode: 'ReturnAsStream',
        streamFormat: 'json',
        streamCompression: this.options.compress ? 'gzip' : 'none',
      });
    } catch (error: unknown) {
      this.releaseTrace(developmentTools, runningTrace);
      throw new Error(`TraceCaptureObserver.onStart command failed: ${String(error)}`, {cause: error});
    }
  }

  /**
   * @inheritdoc
   */
  public async onSampling(_accumulator: Metric, _developmentTools: CDP.Client): Promise<void> {}

  /**
   * @inheritdoc
   */
  public async onStop(accumulator: Metric, developmentTools: CDP.Client): Promise<void> {
    const runningTrace = this.runningTraces.get(developmentTools);
    if (!runningTrace) {
      return;
    }

    try {
      const {stream, dataLossOccurred} = await this.endTracing(developmentTools, runningTrace);
      // Chrome stopped tracing, so the next trace can start while this one is written
      this.releaseTrace(developmentTools, runningTrace);
      if (!stream) {
        throw new Error('No trace stream returned');
      }

      const traceFile = this.buildFilePath();
      const traceSizeBytes = await this.writeStream(developmentTools, stream, traceFile);
      const result: TraceCaptureResult = {
        traceFile,
        traceSizeBytes,
        traceDataLoss: dataLossOccurred ? 1 : 0,
      };
      Object.assign(accumulator, result);
    } catch (error: unknown) {
      throw new Error(`TraceCaptureObserver.onStop command failed: ${String(error)}`, {cause: error});
    } finally {
      this.releaseTrace(developmentTools, runningTrace);
    }
  }

  /**
   * Wait until a trace on the target, which is still stopping, has ended
   *
   * @param client CDP client of the target
   */
  private async waitForPreviousTrace(client: CDP.Client): Promise<void> {
    const runningTrace = this.runningTraces.get(client);
    if (!runningTrace) {
      return;
    }

    let timeout: NodeJS.Timeout | undefined;
    await Promise.race([
      runningTrace.ended,
      new Promise<void>(resolve => {
        timeout = setTimeout(resolve, this.options.startTimeoutInMilliseconds);
      }),
    ]);
    clearTimeout(timeout);
  }

  /**
   * Allow a new trace on the target
   *
   * @param client CDP client of the target
   * @param runningTrace trace that ended
   */
  private releaseTrace(client: CDP.Client, runningTrace: RunningTrace): void {
    if (this.runningTraces.get(client) === runningTrace) {
      this.runningTraces.delete(client);
    }

    runningTrace.markEnded();
  }

  /**
   * Categories to record, including screenshots if requested
   */
  private getCategories(): string[] {
    const categories = [...this.options.categories];
    if (this.options.screenshots && !categories.includes(screenshotTraceCategory)) {
      categories.push(screenshotTraceCategory);
    }

    return categories;
  }

  /**
   * End tracing and wait until Chrome has collected the trace and provides the stream handle.
   * The deadline and the disconnect bound the command as well as the completion, as Chrome can leave either unanswered.
   * All are awaited together, so none can reject unhandled if another one fails first.
   *
   * @param client CDP client of the target
   * @param runningTrace trace to end
   */
  private async endTracing(client: CDP.Client, runningTrace: RunningTrace): Promise<Protocol.Tracing.TracingCompleteEvent> {
    const {promise: completed, resolve: complete} = Promise.withResolvers<Protocol.Tracing.TracingCompleteEvent>();
    const {promise: deadline, reject: expire} = Promise.withResolvers<never>();
    const unsubscribe = client.Tracing.tracingComplete(complete);
    const timeout = setTimeout(() => {
      expire(new Error('Trace was not completed in time'));
    }, tracingCompleteTimeoutInMilliseconds);

    try {
      const [, event] = await Promise.race([
        Promise.all([client.Tracing.end(), completed]),
        deadline,
        this.failOnDisconnect(runningTrace),
      ]);
      return event;
    } finally {
      clearTimeout(timeout);
      unsubscribe();
    }
  }

  /**
   * Reject once the target of the trace disconnects
   *
   * @param runningTrace trace that is ending
   */
  private async failOnDisconnect(runningTrace: RunningTrace): Promise<never> {
    await runningTrace.disconnected;
    throw new Error('Target disconnected before the trace was completed');
  }

  /**
   * Tell the trace that runs on the target when its connection closes
   *
   * @param client CDP client of the target
   */
  private watchDisconnect(client: CDP.Client): void {
    if (this.watchedClients.has(client)) {
      return;
    }

    this.watchedClients.add(client);
    client.on('disconnect', () => {
      this.runningTraces.get(client)?.markDisconnected();
    });
  }

  /**
   * Unique path of the next trace file
   */
  private buildFilePath(): string {
    this.fileCounter++;
    const timestamp = new Date().toISOString().replaceAll(':', '-');
    const extension = this.options.compress ? 'json.gz' : 'json';
    return path.join(this.options.outputDir, `${this.options.filePrefix}-${timestamp}-${this.fileCounter}.${extension}`);
  }

  /**
   * Drain the trace stream into a file
   *
   * @param client CDP client of the target
   * @param handle id of the CDP stream that holds the trace
   * @param filePath where the trace is written, missing folders are created
   * @returns amount of written bytes
   */
  private async writeStream(client: CDP.Client, handle: string, filePath: string): Promise<number> {
    fs.mkdirSync(path.dirname(filePath), {recursive: true});
    const fileStream = fs.createWriteStream(filePath, {flags: 'w'});
    let size = 0;

    try {
      let eof = false;
      while (!eof) {
        // eslint-disable-next-line no-await-in-loop -- the chunks of the stream have to be read in order
        const chunk = await client.IO.read({handle});
        const bytes = Buffer.from(chunk.data, chunk.base64Encoded ? 'base64' : 'utf8');
        size += bytes.length;
        if (!fileStream.write(bytes)) {
          // eslint-disable-next-line no-await-in-loop -- waits for the file stream to drain before the next chunk
          await new Promise<void>(resolve => {
            fileStream.once('drain', () => {
              resolve();
            });
          });
        }

        eof = chunk.eof;
      }
    } finally {
      await new Promise<void>(resolve => {
        fileStream.end(() => {
          resolve();
        });
      });

      try {
        await client.IO.close({handle});
      } catch {
        // The stream is read to its end, the browser releases it with the session
      }
    }

    return size;
  }
}
