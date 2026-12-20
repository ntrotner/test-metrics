import vm from 'node:vm';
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
  ChromiumCDPFixture,
} from '../../chromium.client.fixture';
import {
  nativeChromiumObservers,
} from '..';

type Callback = (...arguments_: unknown[]) => void;

type Page = {
  context: vm.Context;
  emit: (durations: number[]) => void;
  observe: Mock;
};

/**
 * Minimal page context with a controllable PerformanceObserver
 */
function createPage(supportedEntryTypes: string[] = ['longtask']): Page {
  const callbacks: Array<(list: {getEntries: () => Array<{duration: number}>}) => void> = [];
  const observe = vi.fn(() => {
    if (!supportedEntryTypes.includes('longtask')) {
      throw new TypeError('longtask is not supported');
    }
  });
  const context = vm.createContext({
    // eslint-disable-next-line @typescript-eslint/naming-convention -- mirrors the browser global
    PerformanceObserver: class {
      public static readonly supportedEntryTypes = supportedEntryTypes;
      public observe = observe;

      constructor(callback: (list: {getEntries: () => Array<{duration: number}>}) => void) {
        callbacks.push(callback);
      }
    },
  });
  context['window'] = context;

  return {
    context,
    observe,
    emit(durations) {
      for (const callback of callbacks) {
        callback({getEntries: () => durations.map(duration => ({duration}))});
      }
    },
  };
}

/**
 * Let the mocked client evaluate the expressions in the page context
 */
function evaluateIn(page: Page, client: ChromiumCDPFixture) {
  client.send.mockImplementation((_command: string, parameters: {expression: string}, callback: Callback) => {
    callback(false, {result: {type: 'object', value: vm.runInContext(parameters.expression, page.context) as unknown}});
  });
}

describe('LongTasksObserver', () => {
  let client: ChromiumCDPFixture;
  let cdp: CDP.Client;
  let observer: InstanceType<typeof nativeChromiumObservers.longTasks>;

  beforeEach(() => {
    client = new ChromiumCDPFixture();
    cdp = client.client;
    observer = new nativeChromiumObservers.longTasks();
  });

  it('should only use Runtime.evaluate without plugins', async () => {
    const accumulator = {};
    evaluateIn(createPage(), client);

    await observer.onStart(accumulator, cdp);
    await observer.onSampling(accumulator, cdp);
    await observer.onStop(accumulator, cdp);

    expect(observer.name).toStrictEqual('longTasks');
    expect(observer.plugins).toStrictEqual([]);
    expect(observer.capabilities).toStrictEqual(['evaluate']);
    expect(client.send.mock.calls.map((call: unknown[]) => call[0])).toStrictEqual(['Runtime.evaluate', 'Runtime.evaluate', 'Runtime.evaluate']);
    expect(client.send.mock.calls[0]?.[1]).toStrictEqual(expect.objectContaining({returnByValue: true}));
  });

  it('should compute the long task aggregates and the total blocking time', async () => {
    const page = createPage();
    evaluateIn(page, client);
    const start = {};
    const stop: Record<string, number> = {};

    await observer.onStart(start, cdp);
    page.emit([312.4, 87.2]);
    await observer.onStop(stop, cdp);

    expect(start).toStrictEqual({
      longTaskCount: 0, totalLongTasksDuration: 0, totalBlockingTime: 0, maxLongTaskDuration: 0,
    });
    expect(stop['longTaskCount']).toStrictEqual(2);
    expect(stop['totalLongTasksDuration']).toBeCloseTo(399.6);
    expect(stop['totalBlockingTime']).toBeCloseTo(299.6);
    expect(stop['maxLongTaskDuration']).toStrictEqual(312.4);
  });

  it('should install the observer once without buffered entries and reset on every start', async () => {
    const page = createPage();
    evaluateIn(page, client);
    const stop = {};

    await observer.onStart({}, cdp);
    page.emit([100]);
    await observer.onStart({}, cdp);
    page.emit([60]);
    await observer.onStop(stop, cdp);

    expect(page.observe).toHaveBeenCalledTimes(1);
    expect(page.observe).toHaveBeenCalledWith({type: 'longtask', buffered: false});
    expect(stop).toStrictEqual(expect.objectContaining({longTaskCount: 1, totalBlockingTime: 10}));
  });

  it('should accumulate on sampling without resetting', async () => {
    const page = createPage();
    evaluateIn(page, client);
    const firstSample = {};
    const secondSample = {};

    await observer.onStart({}, cdp);
    page.emit([70]);
    await observer.onSampling(firstSample, cdp);
    page.emit([80]);
    await observer.onSampling(secondSample, cdp);

    expect(firstSample).toStrictEqual(expect.objectContaining({longTaskCount: 1, totalBlockingTime: 20}));
    expect(secondSample).toStrictEqual(expect.objectContaining({longTaskCount: 2, totalBlockingTime: 50, maxLongTaskDuration: 80}));
  });

  it('should install the observer with buffered entries when reading a new document', async () => {
    const page = createPage();
    evaluateIn(page, client);

    await observer.onStop({}, cdp);

    expect(page.observe).toHaveBeenCalledWith({type: 'longtask', buffered: true});
  });

  it('should omit the long task keys if long tasks are not supported', async () => {
    const page = createPage(['navigation', 'resource']);
    evaluateIn(page, client);
    const start = {};
    const stop = {heapUsed: 1};

    await observer.onStart(start, cdp);
    await expect(observer.onStop(stop, cdp)).resolves.toBeUndefined();

    expect(start).toStrictEqual({});
    expect(stop).toStrictEqual({heapUsed: 1});
    expect(page.observe).not.toHaveBeenCalled();
  });

  it('should report zeros if long tasks are supported but none occurred', async () => {
    evaluateIn(createPage(), client);
    const accumulator = {};

    await expect(observer.onStop(accumulator, cdp)).resolves.toBeUndefined();
    expect(accumulator).toStrictEqual({
      longTaskCount: 0, totalLongTasksDuration: 0, totalBlockingTime: 0, maxLongTaskDuration: 0,
    });
  });

  it.each([
    ['a protocol error', [new Error('Target closed')]],
    ['an exception in the page', [false, {result: {type: 'object', subtype: 'error'}, exceptionDetails: {text: 'Uncaught'}}]],
    ['an empty value', [false, {result: {type: 'object', subtype: 'null', value: null}}]],
    ['a missing response', [false, undefined]],
  ])('should leave the accumulator untouched on %s', async (_, response) => {
    client.send.mockImplementation((_command: string, _parameters: unknown, callback: Callback) => {
      callback(...response);
    });
    const accumulator = {};

    await expect(observer.onStop(accumulator, cdp)).resolves.toBeUndefined();
    expect(accumulator).toStrictEqual({});
  });

  it('should only copy the known metrics with finite numbers from the page', async () => {
    const value: unknown = JSON.parse('{"__proto__": {"polluted": 1}, "</script>": 5, "longTaskCount": "2", "totalBlockingTime": 12, "maxLongTaskDuration": null}');
    client.send.mockImplementation((_command: string, _parameters: unknown, callback: Callback) => {
      callback(false, {result: {type: 'object', value}});
    });
    const accumulator = {};

    await observer.onStop(accumulator, cdp);

    expect(accumulator).toStrictEqual({totalBlockingTime: 12});
    expect(Object.getPrototypeOf(accumulator)).toBe(Object.prototype);
  });
});
