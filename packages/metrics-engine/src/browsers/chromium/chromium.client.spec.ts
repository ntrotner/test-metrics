import {
  beforeEach,
  describe,
  expect,
  it,
  type Mock,
  vi,
} from 'vitest';
import type CDP from 'chrome-remote-interface';
import {
  Logger,
  type SnapshotOptions,
} from '@test-metrics/core';
import {
  LockFixture,
} from '@test-metrics/core/fixtures';
import {
  type ChromiumMetricObserver,
} from '../../types/observers.interfaces';
import {
  nativeChromiumObservers,
} from './observers';
import {
  ChromiumCDPFixture,
  type SendCallback,
} from './chromium.client.fixture';
import {
  ChromiumClient,
} from '.';

/**
 * Target of the DevTools protocol, as listed by Chromium
 */
const target = (id: string): CDP.Target => ({
  id, type: 'page', url: '', title: '', description: '', devtoolsFrontendUrl: '', webSocketDebuggerUrl: '',
});

/**
 * Listener of a CDP network event
 */
type NetworkCallback = (event: unknown) => void;

/**
 * `send` of a CDP client that answers the given commands, ignores the others and records every command it receives
 *
 * @param responses each command with the arguments of its callback
 * @param executedCommands receives every command in order
 */
function answering(responses: Array<[string, ...Parameters<SendCallback>]>, executedCommands: string[] = []) {
  return (command: string, callback: SendCallback) => {
    executedCommands.push(command);
    const response = responses.find(([name]) => name === command);
    if (response !== undefined) {
      const [, ...callbackArguments] = response;
      callback(...callbackArguments);
    }
  };
}

/**
 * Observer that sets one metric and records the snapshots its target is given in `onStop`
 *
 * @param snapshotsOfTarget snapshots to record, by the CDP client of the target
 */
function recordingObserver(snapshotsOfTarget: Map<CDP.Client, Array<[string, unknown]>>): ChromiumMetricObserver {
  return {
    name: 'recording',
    plugins: [],
    onStart: async () => undefined,
    onSampling: async () => undefined,
    async onStop(accumulator, client, snapshots) {
      accumulator['value'] = 1;
      for (const [name, value] of snapshotsOfTarget.get(client) ?? []) {
        snapshots.recordSnapshot(name, value);
      }
    },
  };
}

/**
 * Recording observer whose `onStop` fails on one target
 *
 * @param failingClient CDP client of the target that fails
 * @param failure error of the failed measurement
 */
function failingOn(failingClient: CDP.Client, failure: Error): ChromiumMetricObserver {
  const observer = recordingObserver(new Map());
  return {
    ...observer,
    async onStop(accumulator, client, snapshots) {
      if (client === failingClient) {
        throw failure;
      }

      await observer.onStop(accumulator, client, snapshots);
    },
  };
}

/**
 * Chromium client on the given targets that never connects to a browser
 *
 * @param clients CDP clients by target id
 * @param snapshotOptions snapshot options of the client
 */
function clientOn(clients: Record<string, CDP.Client>, snapshotOptions?: SnapshotOptions): ChromiumClient {
  const client = new ChromiumClient({}, undefined, snapshotOptions);
  Object.assign(client, {connect: vi.fn().mockResolvedValue(undefined), connectLock: new LockFixture(), clients});
  return client;
}

describe('Chromium client', () => {
  let chromiumClient: ChromiumClient;
  let mockClient: ChromiumCDPFixture;
  let connect: Mock;
  let connectLock: LockFixture;
  let clients: Record<string, CDP.Client>;
  let options: Record<string, any>;

  beforeEach(() => {
    options = {
      launchOptions: {
        args: [
          '--remote-debugging-port=9222',
        ],
      },
    };
    chromiumClient = new ChromiumClient(options);
    mockClient = new ChromiumCDPFixture();
    // Disable connect function as it's environment specific and I don't care mocking the CDP client
    connect = vi.fn().mockResolvedValue(undefined);
    chromiumClient.connect = connect;
    connectLock = new LockFixture();
    clients = {mockClient: mockClient.client};
    // Replaces the private members, which are readonly
    Object.assign(chromiumClient, {connectLock, clients});
  });

  it('should give the correct browser name', () => {
    expect(chromiumClient.getBrowserName()).toStrictEqual('chromium');
  });

  it('should log an observer that fails on one target and still return the metrics of the others', async () => {
    const warningSpy = vi.spyOn(Logger, 'warning').mockImplementation(() => {});
    // The connection takes longer than the failing measurement, which must not go unhandled meanwhile
    connect.mockImplementation(async () => new Promise(resolve => {
      setTimeout(resolve, 5);
    }));
    const closedClient = new ChromiumCDPFixture().client;
    Object.assign(clients, {closedClient});
    const observer = failingOn(closedClient, new Error('WebSocket is not open: readyState 3 (CLOSED)'));

    const response = await chromiumClient.getMetric(observer, 'onStop');
    const warnings = warningSpy.mock.calls;
    warningSpy.mockRestore();

    expect(response).toStrictEqual([{metric: {value: 1}}]);
    expect(warnings).toStrictEqual([['Failed to fetch metric recording in onStop for target', 'closedClient', 'Error: WebSocket is not open: readyState 3 (CLOSED)']]);
  });

  // oxlint-disable-next-line vitest/no-disabled-tests -- times out against the mocked client, kept for when it is fixed
  it.skip('should return an empty list if metric is unsupported', async () => {
    const testObserver = new nativeChromiumObservers.usedJsHeapSize();
    const response = await chromiumClient.getMetric(testObserver, 'onStart');

    expect(connect).toHaveBeenCalled();
    expect(response).toStrictEqual([]);
  }, 30_000);

  // oxlint-disable-next-line vitest/no-disabled-tests -- times out against the mocked client, kept for when it is fixed
  it.skip('should shortly remain in the waiting stage due to connect lock', async () => {
    connectLock.isLocked.mockReturnValue(true);
    const testObserver = new nativeChromiumObservers.usedJsHeapSize();
    const response = await chromiumClient.getMetric(testObserver, 'onStart');

    expect(connectLock.notifyOnUnlock).toHaveBeenCalled();
    expect(connect).not.toHaveBeenCalled();
    expect(response).toStrictEqual([]);
  }, 30_000);

  it('should activate the Performance domain and return the requested metric for UsedJsHeapSizeObserver', async () => {
    const testObserver = new nativeChromiumObservers.usedJsHeapSize();
    const executedCommands: string[] = [];
    mockClient.send.mockImplementation(answering([
      ['Performance.enable', false],
      ['Performance.getMetrics', false, {metrics: [{name: testObserver.chromiumCompatibleName, value: 123}]}],
    ], executedCommands));
    const responseStop = await chromiumClient.getMetric(testObserver, 'onStop');

    expect(connect).toHaveBeenCalled();
    expect({
      commands: executedCommands.slice(0, 2),
      response: responseStop,
    }).toStrictEqual({
      commands: ['Performance.enable', 'Performance.getMetrics'],
      response: [{metric: {[testObserver.name]: 123}}],
    });

    mockClient.send.mockImplementation(answering([['Performance.enable', true], ['Performance.getMetrics', true, {}]], executedCommands));
    const responseFailed = await chromiumClient.getMetric(testObserver, 'onStart');

    expect({commands: executedCommands.slice(2, 4), response: responseFailed}).toStrictEqual({commands: ['Performance.enable', 'Performance.getMetrics'], response: [{metric: {}}]});

    mockClient.send.mockImplementation(answering([['Performance.enable', true], ['Performance.getMetrics', false, {metrics: []}]], executedCommands));
    const responseEmptyMetrics = await chromiumClient.getMetric(testObserver, 'onStart');

    expect({commands: executedCommands.slice(3, 4), response: responseEmptyMetrics}).toStrictEqual({commands: ['Performance.getMetrics'], response: [{metric: {}}]});
  });

  it('should activate the Performance domain and return the requested metric for TotalJsHeapSizeObserver', async () => {
    const testObserver = new nativeChromiumObservers.totalJsHeapSize();
    const executedCommands: string[] = [];
    mockClient.send.mockImplementation(answering([
      ['Performance.enable', true],
      ['Performance.getMetrics', false, {metrics: [{name: testObserver.chromiumCompatibleName, value: 456}]}],
    ], executedCommands));
    const responseStop = await chromiumClient.getMetric(testObserver, 'onStop');

    expect(connect).toHaveBeenCalled();
    expect({
      commands: executedCommands.slice(0, 2),
      response: responseStop,
    }).toStrictEqual({
      commands: ['Performance.enable', 'Performance.getMetrics'],
      response: [{metric: {[testObserver.name]: 456}}],
    });

    mockClient.send.mockImplementation(answering([['Performance.enable', true], ['Performance.getMetrics', true, {}]], executedCommands));
    const responseFailed = await chromiumClient.getMetric(testObserver, 'onStart');

    expect({commands: executedCommands.slice(2, 4), response: responseFailed}).toStrictEqual({commands: ['Performance.enable', 'Performance.getMetrics'], response: [{metric: {}}]});

    mockClient.send.mockImplementation(answering([['Performance.enable', true], ['Performance.getMetrics', false, {metrics: []}]], executedCommands));
    const responseEmptyMetrics = await chromiumClient.getMetric(testObserver, 'onStart');

    expect({commands: executedCommands.slice(3, 4), response: responseEmptyMetrics}).toStrictEqual({commands: ['Performance.getMetrics'], response: [{metric: {}}]});
  });

  it('should activate the Performance domain and return the requested metric for AllPerformanceMetricsObserver', async () => {
    const testObserver = new nativeChromiumObservers.allPerformanceMetrics();
    const executedCommands: string[] = [];
    mockClient.send.mockImplementation(answering([
      ['Performance.enable', true],
      ['Performance.getMetrics', false, {metrics: [{name: 'MetricOne', value: 456}, {name: 'MetricTwo', value: 123}, {name: 'MetricThree', value: 789}]}],
    ], executedCommands));
    const responseStop = await chromiumClient.getMetric(testObserver, 'onStop');

    expect(connect).toHaveBeenCalled();
    expect({
      commands: executedCommands.slice(0, 2),
      response: responseStop,
    }).toStrictEqual({
      commands: ['Performance.enable', 'Performance.getMetrics'],
      // eslint-disable-next-line @typescript-eslint/naming-convention -- CDP names its performance metrics in PascalCase
      response: [{metric: {MetricOne: 456, MetricTwo: 123, MetricThree: 789}}],
    });

    mockClient.send.mockImplementation(answering([['Performance.enable', true], ['Performance.getMetrics', true, {}]], executedCommands));
    const responseFailed = await chromiumClient.getMetric(testObserver, 'onStart');

    expect({commands: executedCommands.slice(2, 4), response: responseFailed}).toStrictEqual({commands: ['Performance.enable', 'Performance.getMetrics'], response: [{metric: {}}]});

    mockClient.send.mockImplementation(answering([['Performance.enable', true], ['Performance.getMetrics', false, {metrics: []}]], executedCommands));
    const responseEmptyMetrics = await chromiumClient.getMetric(testObserver, 'onStart');

    expect({commands: executedCommands.slice(3, 4), response: responseEmptyMetrics}).toStrictEqual({commands: ['Performance.getMetrics'], response: [{metric: {}}]});
  });

  it('should activate multiple domains and return the requested metric for HeapDumpObserver', async () => {
    const testObserver = new nativeChromiumObservers.heapDump({triggerGarbageCollectionOnObserve: true});
    const executedCommands: string[] = [];
    mockClient.send.mockImplementation(answering([['HeapProfiler.enable', true], ['HeapProfiler.collectGarbage', true]], executedCommands));
    mockClient.HeapProfiler.addHeapSnapshotChunk = vi.fn()
      .mockImplementation((callback: (parameters: unknown) => void) => {
        setTimeout(() => {
          callback({chunk: 'test'});
        }, 1);
        return () => {};
      });
    mockClient.HeapProfiler.reportHeapSnapshotProgress = vi.fn()
      .mockImplementation((callback: (parameters: unknown) => void) => {
        setTimeout(() => {
          callback({finished: true});
        }, 1);
        return () => {};
      });
    const responseStop = await chromiumClient.getMetric(testObserver, 'onSampling');
    expect(connect).toHaveBeenCalled();
    expect({commands: executedCommands.slice(0, 1), response: responseStop}).toStrictEqual({commands: ['HeapProfiler.enable'], response: [{metric: {heap: 'test'}}]});

    mockClient.HeapProfiler.addHeapSnapshotChunk = vi.fn()
      .mockImplementation((callback: (parameters: unknown) => void) => {
        setTimeout(() => {
          callback({chunk: 'test2'});
        }, 1);
        return () => {};
      });
    const responseStart = await chromiumClient.getMetric(testObserver, 'onStart');
    expect({commands: executedCommands.slice(1, 3), response: responseStart}).toStrictEqual({commands: ['HeapProfiler.collectGarbage', 'HeapProfiler.enable'], response: [{metric: {heap: 'test2'}}]});
  });

  it('should activate multiple domains and return the requested metric for HeapProfilerSamplingObserver', async () => {
    const testObserver = new nativeChromiumObservers.heapProfilerSampling({triggerGarbageCollectionOnObserve: true});
    const executedCommands: string[] = [];
    mockClient.send.mockImplementation(answering([['HeapProfiler.enable', true], ['HeapProfiler.collectGarbage', true]], executedCommands));
    mockClient.HeapProfiler.stopSampling = vi.fn().mockReturnValue(Promise.resolve({profile: {}}));
    const responseSampling = await chromiumClient.getMetric(testObserver, 'onSampling');
    expect(connect).toHaveBeenCalled();
    expect({commands: executedCommands.slice(0, 2), response: responseSampling}).toStrictEqual({commands: ['HeapProfiler.enable', 'HeapProfiler.collectGarbage'], response: [{metric: {}}]});

    const responseStart = await chromiumClient.getMetric(testObserver, 'onStart');
    expect({commands: executedCommands.slice(2, 4), response: responseStart}).toStrictEqual({commands: ['HeapProfiler.enable', 'HeapProfiler.collectGarbage'], response: [{metric: {}}]});

    const responseStop = await chromiumClient.getMetric(testObserver, 'onStop');
    expect({
      commands: executedCommands.slice(4, 6),
      response: responseStop,
    }).toStrictEqual({
      commands: ['HeapProfiler.enable', 'HeapProfiler.collectGarbage'],
      response: [{metric: {heapProfilerSampling: '{}'}}],
    });
  });

  it('should activate the Profiler domain and return the cpu usage for CpuProfiler', async () => {
    const testObserver = new nativeChromiumObservers.cpuProfiler({samplingIntervalInMicroseconds: 500, triggerGarbageCollectionOnObserve: false});
    const executedCommands: string[] = [];
    mockClient.send.mockImplementation((command: string, callback: SendCallback) => {
      executedCommands.push(command);
      callback(false);
    });
    mockClient.Profiler.stop = vi.fn().mockReturnValue(Promise.resolve({
      profile: {
        nodes: [
          {
            id: 1, callFrame: {
              functionName: '(root)', url: '', lineNumber: -1, columnNumber: -1, scriptId: '0',
            }, children: [2, 3, 4],
          },
          {
            id: 2, callFrame: {
              functionName: 'render', url: 'app.js', lineNumber: 9, columnNumber: 4, scriptId: '1',
            },
          },
          {
            id: 3, callFrame: {
              functionName: '(garbage collector)', url: '', lineNumber: -1, columnNumber: -1, scriptId: '0',
            },
          },
          {
            id: 4, callFrame: {
              functionName: '(idle)', url: '', lineNumber: -1, columnNumber: -1, scriptId: '0',
            },
          },
        ],
        startTime: 0,
        endTime: 5000,
        samples: [2, 2, 3, 4],
        timeDeltas: [1000, 1000, 1000, 1000],
      },
    }));

    const responseStart = await chromiumClient.getMetric(testObserver, 'onStart');
    expect(mockClient.Profiler.setSamplingInterval).toHaveBeenCalledWith({interval: 500});
    expect(mockClient.Profiler.start).toHaveBeenCalled();
    expect({command: executedCommands[0], response: responseStart}).toStrictEqual({command: 'Profiler.enable', response: [{metric: {}}]});

    const responseSampling = await chromiumClient.getMetric(testObserver, 'onSampling');
    const responseStop = await chromiumClient.getMetric(testObserver, 'onStop');
    expect({sampling: responseSampling, stop: responseStop}).toStrictEqual({
      sampling: [{metric: {}}], stop: [{
        metric: {
          cpuProfileDuration: 5,
          cpuProfileSampleCount: 4,
          cpuProfileActiveTime: 3,
          cpuProfileScriptTime: 2,
          cpuProfileGarbageCollectorTime: 1,
          cpuProfileProgramTime: 0,
          cpuProfileIdleTime: 1,
        },
      }],
    });

    mockClient.Profiler.stop = vi.fn().mockReturnValue(Promise.reject(new Error('not started')));
    const responseFailed = await chromiumClient.getMetric(testObserver, 'onStop');
    expect(responseFailed).toStrictEqual([]);
  });

  it('should activate multiple domains and return the requested metric for HeapObjectsTrackingObserver', async () => {
    const testObserver = new nativeChromiumObservers.heapObjectsTracking({triggerGarbageCollectionOnObserve: true});
    const executedCommands: string[] = [];
    mockClient.send.mockImplementation(answering([['HeapProfiler.enable', true], ['HeapProfiler.collectGarbage', true]], executedCommands));
    mockClient.HeapProfiler.addHeapSnapshotChunk = vi.fn()
      .mockImplementation((callback: (parameters: unknown) => void) => {
        setTimeout(() => {
          callback({chunk: 'test'});
        }, 1);
        return () => {};
      });
    mockClient.HeapProfiler.reportHeapSnapshotProgress = vi.fn()
      .mockImplementation((callback: (parameters: unknown) => void) => {
        setTimeout(() => {
          callback({finished: true});
        }, 1);
        return () => {};
      });
    mockClient.HeapProfiler.startTrackingHeapObjects = vi.fn().mockReturnValue(Promise.resolve({profile: {}}));
    mockClient.HeapProfiler.stopTrackingHeapObjects = vi.fn().mockReturnValue(Promise.resolve({profile: {}}));
    await chromiumClient.getMetric(testObserver, 'onStart');
    const responseStop = await chromiumClient.getMetric(testObserver, 'onStop');
    expect(connect).toHaveBeenCalled();
    expect({commands: executedCommands.slice(0, 1), response: responseStop}).toStrictEqual({commands: ['HeapProfiler.enable'], response: [{metric: {heapObjectsTracking: ''}}]});

    mockClient.HeapProfiler.addHeapSnapshotChunk = vi.fn()
      .mockImplementation((callback: (parameters: unknown) => void) => {
        setTimeout(() => {
          callback({chunk: 'test2'});
        }, 1);
        return () => {};
      });
  });

  it('should skip connection to specific target if already exists', async () => {
    const buildOptions = vi.fn();
    Object.assign(chromiumClient, {buildOptions});
    await chromiumClient['connectToTarget'](target('mockClient'));

    expect(clients['mockClient']).toBeTruthy();
    expect(buildOptions).not.toHaveBeenCalled();
  });

  it('should connect to specific target', async () => {
    const response = chromiumClient['buildOptions']('mockTarget');

    expect(response.target).toStrictEqual('mockTarget');
  });

  it('should build options with targetId', async () => {
    const buildOptions = vi.fn();
    Object.assign(chromiumClient, {buildOptions});
    await chromiumClient['connectToTarget'](target('mockTarget'));

    expect(buildOptions).toHaveBeenCalled();
  });

  it('should destroy all client', async () => {
    const executedCommands: string[] = [];
    mockClient.send.mockImplementation(async (command: string) =>
      new Promise(resolve => {
        executedCommands.push(command);
        resolve(true);
      }));
    await chromiumClient.destroy();

    expect(executedCommands[0]).toStrictEqual('IO.close');
  });

  it('should destroy specific client that exist', async () => {
    const executedCommands: string[] = [];
    mockClient.send.mockImplementation(async (command: string) =>
      new Promise(resolve => {
        executedCommands.push(command);
        resolve(true);
      }));
    await chromiumClient.destroy('mockClient');
    await chromiumClient.destroy('mockClientNotExisting');

    expect(executedCommands[0]).toStrictEqual('IO.close');
    expect(executedCommands.length).toStrictEqual(1);
  });

  it('should activate the Network domain and return network activity metrics', async () => {
    const testObserver = new nativeChromiumObservers.networkActivity();
    const executedCommands: string[] = [];
    const networkCallbacks: Record<string, NetworkCallback> = {};

    mockClient.send.mockImplementation(answering([['Network.enable', false], ['Network.disable', false]], executedCommands));

    mockClient.Network.requestWillBeSent.mockImplementation((cb: NetworkCallback) => {
      networkCallbacks['requestWillBeSent'] = cb;
      return vi.fn();
    });
    mockClient.Network.responseReceived.mockImplementation((cb: NetworkCallback) => {
      networkCallbacks['responseReceived'] = cb;
      return vi.fn();
    });
    mockClient.Network.loadingFinished.mockImplementation((cb: NetworkCallback) => {
      networkCallbacks['loadingFinished'] = cb;
      return vi.fn();
    });
    mockClient.Network.loadingFailed.mockImplementation((cb: NetworkCallback) => {
      networkCallbacks['loadingFailed'] = cb;
      return vi.fn();
    });

    const response = await chromiumClient.getMetric(testObserver, 'onStop');

    expect(connect).toHaveBeenCalled();
    expect(executedCommands).toContain('Network.enable');
    expect(response[0]?.metric['networkActivities']).toBeDefined();
  });

  it('should subscribe to the network events of every client', async () => {
    const testObserver = new nativeChromiumObservers.networkActivity();
    const firstClient = new ChromiumCDPFixture();
    const secondClient = new ChromiumCDPFixture();

    await testObserver.onStart({}, firstClient.client);
    await testObserver.onStop({}, firstClient.client);
    await testObserver.onStart({}, secondClient.client);
    await testObserver.onStart({}, secondClient.client);

    expect(firstClient.Network.requestWillBeSent).toHaveBeenCalledTimes(1);
    expect(secondClient.Network.requestWillBeSent).toHaveBeenCalledTimes(1);
  });

  it('should include details when includeDetailsInSampling is true', async () => {
    const testObserver = new nativeChromiumObservers.networkActivity({triggerGarbageCollectionOnObserve: false, includeDetailsInSampling: true});
    const networkCallbacks: Record<string, NetworkCallback> = {};

    mockClient.send.mockImplementation(answering([['Network.enable', false]]));

    mockClient.Network.requestWillBeSent.mockImplementation((cb: NetworkCallback) => {
      networkCallbacks['requestWillBeSent'] = cb;
      return vi.fn();
    });
    mockClient.Network.responseReceived.mockImplementation((cb: NetworkCallback) => {
      networkCallbacks['responseReceived'] = cb;
      return vi.fn();
    });
    mockClient.Network.loadingFinished.mockImplementation((cb: NetworkCallback) => {
      networkCallbacks['loadingFinished'] = cb;
      return vi.fn();
    });
    mockClient.Network.loadingFailed.mockImplementation((cb: NetworkCallback) => {
      networkCallbacks['loadingFailed'] = cb;
      return vi.fn();
    });

    const response = await chromiumClient.getMetric(testObserver, 'onSampling');

    expect(response[0]?.metric['networkActivities']).toBeDefined();
  });

  it('should not include details when includeDetailsInSampling is false (default)', async () => {
    const testObserver = new nativeChromiumObservers.networkActivity();
    const networkCallbacks: Record<string, NetworkCallback> = {};

    mockClient.send.mockImplementation(answering([['Network.enable', false]]));

    mockClient.Network.requestWillBeSent.mockImplementation((cb: NetworkCallback) => {
      networkCallbacks['requestWillBeSent'] = cb;
      return vi.fn();
    });
    mockClient.Network.responseReceived.mockImplementation((cb: NetworkCallback) => {
      networkCallbacks['responseReceived'] = cb;
      return vi.fn();
    });
    mockClient.Network.loadingFinished.mockImplementation((cb: NetworkCallback) => {
      networkCallbacks['loadingFinished'] = cb;
      return vi.fn();
    });
    mockClient.Network.loadingFailed.mockImplementation((cb: NetworkCallback) => {
      networkCallbacks['loadingFailed'] = cb;
      return vi.fn();
    });

    const response = await chromiumClient.getMetric(testObserver, 'onSampling');

    expect(response[0]?.metric['networkActivities']).toStrictEqual([]);
  });

  it('should attach the snapshots an observer records while snapshots are enabled', async () => {
    const page = new ChromiumCDPFixture().client;
    const observer = recordingObserver(new Map([[page, [['store', {todos: ['a', 'b']}], ['count', 1], ['count', 2]]]]));

    const response = await clientOn({page}, {enabled: true, maxBytes: 65_536}).getMetric(observer, 'onStop');

    expect(response).toStrictEqual([{metric: {value: 1}, snapshots: {store: {todos: ['a', 'b']}, count: 2}}]);
  });

  it('should attach no snapshots key while snapshots are disabled', async () => {
    const page = new ChromiumCDPFixture().client;
    const observer = recordingObserver(new Map([[page, [['store', {todos: []}]]]]));

    const disabled = await clientOn({page}, {enabled: false, maxBytes: 65_536}).getMetric(observer, 'onStop');
    const withoutOptions = await clientOn({page}).getMetric(observer, 'onStop');

    expect({disabled, withoutOptions}).toStrictEqual({disabled: [{metric: {value: 1}}], withoutOptions: [{metric: {value: 1}}]});
  });

  it('should drop oversize, invalid, empty-named and reserved-named snapshots with a warning and keep the metric', async () => {
    const warning = vi.spyOn(Logger, 'warning').mockImplementation(() => undefined);
    const page = new ChromiumCDPFixture().client;
    const observer = recordingObserver(new Map([[page, [['oversize', 'x'.repeat(20)], ['invalid', () => 1], ['', 1], ['constructor', 1]]]]));

    const response = await clientOn({page}, {enabled: true, maxBytes: 10}).getMetric(observer, 'onStop');

    expect({response, warnings: warning.mock.calls.length}).toStrictEqual({response: [{metric: {value: 1}}], warnings: 4});
    warning.mockRestore();
  });

  it('should keep the snapshots of two targets apart', async () => {
    const first = new ChromiumCDPFixture().client;
    const second = new ChromiumCDPFixture().client;
    const observer = recordingObserver(new Map([[first, [['page', {id: 1}]]], [second, [['page', {id: 2}], ['only', true]]]]));

    const response = await clientOn({first, second}, {enabled: true, maxBytes: 65_536}).getMetric(observer, 'onStop');

    expect(response).toStrictEqual([
      {metric: {value: 1}, snapshots: {page: {id: 1}}},
      {metric: {value: 1}, snapshots: {page: {id: 2}, only: true}},
    ]);
  });
});
