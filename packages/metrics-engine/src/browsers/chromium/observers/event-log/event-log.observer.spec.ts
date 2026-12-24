import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import {
  computeEventLogSignature,
  isEventLogEntryList,
  Logger,
  type Metric,
} from '@test-metrics/core';
import {
  ChromiumCDPFixture,
} from '../../chromium.client.fixture';
import {
  nativeChromiumObservers,
} from '..';
import {
  EventLogObserver,
} from './event-log.observer';

type Listener = (event: unknown) => void;

/**
 * Client whose Runtime, Page and Network events can be emitted
 */
function createClient() {
  const listeners = new Map<string, Listener>();
  const subscribe = (event: string) => (listener: Listener) => {
    listeners.set(event, listener);
    return () => {};
  };

  const fixture = new ChromiumCDPFixture();
  fixture.Runtime.consoleAPICalled.mockImplementation(subscribe('consoleAPICalled'));
  fixture.Runtime.exceptionThrown.mockImplementation(subscribe('exceptionThrown'));
  fixture.Page.frameNavigated.mockImplementation(subscribe('frameNavigated'));
  fixture.Network.requestWillBeSent.mockImplementation(subscribe('requestWillBeSent'));

  const emit = (event: string, parameters: unknown) => {
    listeners.get(event)?.(parameters);
  };

  return {
    cdp: fixture.client,
    fixture,
    console(type: string, ...values: unknown[]) {
      emit('consoleAPICalled', {
        type, timestamp: Date.now(), executionContextId: 1, args: values.map(value => ({type: typeof value, value})),
      });
    },
    exception(description: string | undefined, text = 'Uncaught') {
      emit('exceptionThrown', {
        timestamp: Date.now(),
        exceptionDetails: {
          exceptionId: 1, text, lineNumber: 0, columnNumber: 0, exception: {type: 'object', description},
        },
      });
    },
    navigate(url: string, parentId?: string) {
      emit('frameNavigated', {frame: {id: 'frame', parentId, url}, type: 'Navigation'});
    },
    request(method: string, url: string, requestId = 'request') {
      emit('requestWillBeSent', {requestId, timestamp: Date.now(), request: {method, url, headers: {}}});
    },
  };
}

/**
 * Stops the window of the client and reads the entries from its event file, or an empty list when no file was written
 */
async function stopAndRead(observer: EventLogObserver, client: ReturnType<typeof createClient>): Promise<{accumulator: Metric; entries: unknown}> {
  const accumulator: Metric = {};
  await observer.onStop(accumulator, client.cdp);
  const file = accumulator['eventLogFile'];
  const entries: unknown = typeof file === 'string' ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
  return {accumulator, entries};
}

describe('Event log observer', () => {
  let outputDir: string;

  beforeEach(() => {
    outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'event-log-'));
  });

  afterEach(() => {
    fs.rmSync(outputDir, {recursive: true, force: true});
    vi.restoreAllMocks();
  });

  it('should be registered as eventLog', () => {
    expect(new nativeChromiumObservers.eventLog().name).toStrictEqual('eventLog');
  });

  it('should fail at construction for a normalize pattern that is neither a string nor a RegExp', () => {
    // @ts-expect-error -- an untyped config can pass any value as the pattern
    expect(() => new EventLogObserver({normalize: [{pattern: {}, replacement: ''}]})).toThrow('eventLog normalize pattern must be a string or a RegExp, got object');
  });

  it('should keep the entries of all kinds in arrival order', async () => {
    const observer = new EventLogObserver({outputDir});
    const client = createClient();

    await observer.onStart({}, client.cdp);
    client.request('get', 'https://shop.com/api?session=1');
    client.navigate('https://shop.com/cart#top');
    client.console('error', 'failed', 42);
    client.exception('TypeError: x is undefined\n    at main.js:1:1');
    const {entries} = await stopAndRead(observer, client);

    expect(entries).toStrictEqual([
      {kind: 'request', text: 'get https://shop.com/api'},
      {kind: 'navigation', text: 'https://shop.com/cart'},
      {kind: 'console', text: 'error:failed 42'},
      {kind: 'error', text: 'TypeError: x is undefined'},
    ]);
  });

  it('should count every kind but only console messages of type error as console errors', async () => {
    const observer = new EventLogObserver();
    const client = createClient();
    const sampled: Metric = {};
    const stopped: Metric = {};

    await observer.onStart({}, client.cdp);
    client.console('warning', 'slow');
    client.console('error', 'failed');
    client.exception(undefined, 'Uncaught 1');
    await observer.onSampling(sampled, client.cdp);
    client.navigate('https://shop.com/');
    client.request('GET', 'https://shop.com/');
    await observer.onStop(stopped, client.cdp);
    const {eventLogSignature, ...stoppedCounters} = stopped;

    expect({sampled, stopped: stoppedCounters, signature: typeof eventLogSignature}).toStrictEqual({
      sampled: {
        totalEventLogEvents: 3, totalConsoleErrors: 1, totalPageErrors: 1, totalNavigations: 0,
      },
      stopped: {
        totalEventLogEvents: 5, totalConsoleErrors: 1, totalPageErrors: 1, totalNavigations: 1,
      },
      signature: 'string',
    });
  });

  it('should write zero counters at the start', async () => {
    const accumulator: Metric = {};

    await new EventLogObserver().onStart(accumulator, createClient().cdp);

    expect(accumulator).toStrictEqual({
      totalEventLogEvents: 0, totalConsoleErrors: 0, totalPageErrors: 0, totalNavigations: 0,
    });
  });

  it('should only subscribe the listeners of the enabled kinds', async () => {
    const client = createClient();

    await new EventLogObserver({kinds: ['error', 'request']}).onStart({}, client.cdp);

    expect([
      client.fixture.Runtime.consoleAPICalled.mock.calls.length,
      client.fixture.Runtime.exceptionThrown.mock.calls.length,
      client.fixture.Page.frameNavigated.mock.calls.length,
      client.fixture.Network.requestWillBeSent.mock.calls.length,
    ]).toStrictEqual([0, 1, 0, 1]);
  });

  it('should apply the url filter to requests and navigations only', async () => {
    const observer = new EventLogObserver({urlFilter: '*shop.com*', outputDir});
    const client = createClient();

    await observer.onStart({}, client.cdp);
    client.request('GET', 'https://ads.net/pixel');
    client.request('GET', 'https://shop.com/api');
    client.navigate('https://ads.net/frame');
    client.navigate('https://shop.com/');
    client.console('log', 'from ads.net');
    client.exception('Error: ads.net');
    const {entries} = await stopAndRead(observer, client);

    expect(entries).toStrictEqual([
      {kind: 'request', text: 'GET https://shop.com/api'},
      {kind: 'navigation', text: 'https://shop.com/'},
      {kind: 'console', text: 'log:from ads.net'},
      {kind: 'error', text: 'Error: ads.net'},
    ]);
  });

  it('should match a RegExp url filter against the full url', async () => {
    const observer = new EventLogObserver({urlFilter: /^https:\/\/shop\.com\/api\?/, outputDir});
    const client = createClient();

    await observer.onStart({}, client.cdp);
    client.request('GET', 'https://shop.com/api?session=1');
    client.request('GET', 'https://shop.com/api');
    client.navigate('https://shop.com/');
    const {entries} = await stopAndRead(observer, client);

    expect(entries).toStrictEqual([{kind: 'request', text: 'GET https://shop.com/api'}]);
  });

  it('should ignore navigations of sub-frames', async () => {
    const observer = new EventLogObserver({outputDir});
    const client = createClient();

    await observer.onStart({}, client.cdp);
    client.navigate('https://ads.net/frame', 'main-frame');
    const {accumulator, entries} = await stopAndRead(observer, client);

    expect({entries, navigations: accumulator['totalNavigations'], files: fs.readdirSync(outputDir)}).toStrictEqual({entries: [], navigations: 0, files: []});
  });

  it('should reset the window on start without subscribing again', async () => {
    const observer = new EventLogObserver({outputDir});
    const client = createClient();

    await observer.onStart({}, client.cdp);
    client.console('error', 'previous step');
    await observer.onStart({}, client.cdp);
    client.console('log', 'this step');
    const {accumulator, entries} = await stopAndRead(observer, client);

    expect({
      entries,
      events: accumulator['totalEventLogEvents'],
      consoleErrors: accumulator['totalConsoleErrors'],
      subscriptions: client.fixture.Runtime.consoleAPICalled.mock.calls.length,
    }).toStrictEqual({
      entries: [{kind: 'console', text: 'log:this step'}], events: 1, consoleErrors: 0, subscriptions: 1,
    });
  });

  it('should subscribe lazily from sampling', async () => {
    const observer = new EventLogObserver();
    const client = createClient();
    const accumulator: Metric = {};

    await observer.onSampling({}, client.cdp);
    client.request('GET', 'https://shop.com/');
    await observer.onSampling(accumulator, client.cdp);

    expect(accumulator['totalEventLogEvents']).toStrictEqual(1);
  });

  it('should keep a separate window for each client', async () => {
    const observer = new EventLogObserver({outputDir});
    const first = createClient();
    const second = createClient();

    await observer.onStart({}, first.cdp);
    await observer.onStart({}, second.cdp);
    first.console('log', 'first');
    second.request('GET', 'https://shop.com/');
    const firstStop = await stopAndRead(observer, first);
    const secondStop = await stopAndRead(observer, second);

    expect([firstStop.entries, secondStop.entries]).toStrictEqual([
      [{kind: 'console', text: 'log:first'}],
      [{kind: 'request', text: 'GET https://shop.com/'}],
    ]);
  });

  it('should normalise the text with the configured rules', async () => {
    const observer = new EventLogObserver({normalize: [{pattern: /id=\d+/, replacement: 'id=<n>'}], outputDir});
    const client = createClient();

    await observer.onStart({}, client.cdp);
    client.console('log', 'user id=12', 'order id=34');
    const {entries} = await stopAndRead(observer, client);

    expect(entries).toStrictEqual([{kind: 'console', text: 'log:user id=<n> order id=<n>'}]);
  });

  it('should describe console arguments without a value by their description', async () => {
    const observer = new EventLogObserver({outputDir});
    const client = createClient();

    await observer.onStart({}, client.cdp);
    client.console('log', null, undefined, {cart: 1});
    const {entries} = await stopAndRead(observer, client);

    expect(entries).toStrictEqual([{kind: 'console', text: 'log:null undefined object'}]);
  });

  describe('maxEvents, signature and event file', () => {
    /**
     * Metrics at stop of a window in which `emit` sends the events
     */
    async function stopAfter(observer: EventLogObserver, emit: (client: ReturnType<typeof createClient>) => void): Promise<Metric> {
      const client = createClient();
      const accumulator: Metric = {};
      await observer.onStart({}, client.cdp);
      emit(client);
      await observer.onStop(accumulator, client.cdp);
      return accumulator;
    }

    it('should keep the first maxEvents entries, count every event and warn once per window', async () => {
      const warningSpy = vi.spyOn(Logger, 'warning').mockImplementation(() => {});
      const observer = new EventLogObserver({maxEvents: 2, outputDir});
      const client = createClient();

      await observer.onStart({}, client.cdp);
      client.console('error', 'first');
      client.console('error', 'second');
      client.console('error', 'third');
      client.console('error', 'fourth');
      const {accumulator, entries} = await stopAndRead(observer, client);

      expect({
        entries,
        events: accumulator['totalEventLogEvents'],
        consoleErrors: accumulator['totalConsoleErrors'],
        warnings: warningSpy.mock.calls.length,
      }).toStrictEqual({
        entries: [{kind: 'console', text: 'error:first'}, {kind: 'console', text: 'error:second'}], events: 4, consoleErrors: 4, warnings: 1,
      });
    });

    it('should warn again in the next window', async () => {
      const warningSpy = vi.spyOn(Logger, 'warning').mockImplementation(() => {});
      const observer = new EventLogObserver({maxEvents: 1});
      const client = createClient();

      await observer.onStart({}, client.cdp);
      client.console('log', 'a');
      client.console('log', 'b');
      await observer.onStart({}, client.cdp);
      client.console('log', 'a');
      client.console('log', 'b');

      expect(warningSpy.mock.calls.length).toStrictEqual(2);
    });

    it('should keep 1000 entries by default', async () => {
      vi.spyOn(Logger, 'warning').mockImplementation(() => {});
      const observer = new EventLogObserver({outputDir});
      const client = createClient();

      await observer.onStart({}, client.cdp);
      for (let index = 0; index < 1001; index++) {
        client.console('log', index);
      }

      const {entries} = await stopAndRead(observer, client);

      expect(entries).toHaveLength(1000);
    });

    it('should write the signature of an empty window at stop without a file', async () => {
      const accumulator = await stopAfter(new EventLogObserver({outputDir}), () => {});

      expect({accumulator, files: fs.readdirSync(outputDir)}).toStrictEqual({
        accumulator: {
          totalEventLogEvents: 0, totalConsoleErrors: 0, totalPageErrors: 0, totalNavigations: 0, eventLogSignature: computeEventLogSignature([]),
        },
        files: [],
      });
    });

    it('should not write the signature during sampling', async () => {
      const observer = new EventLogObserver();
      const client = createClient();
      const accumulator: Metric = {};

      await observer.onStart({}, client.cdp);
      await observer.onSampling(accumulator, client.cdp);

      expect(accumulator).not.toHaveProperty('eventLogSignature');
    });

    it('should give the same signature for the same sequence regardless of ids and timestamps', async () => {
      const observer = new EventLogObserver();
      const first = await stopAfter(observer, client => {
        client.request('GET', 'https://shop.com/api', 'request-1');
        client.console('log', 'loaded');
      });
      const second = await stopAfter(observer, client => {
        client.request('GET', 'https://shop.com/api', 'request-2');
        client.console('log', 'loaded');
      });

      expect(first['eventLogSignature']).toStrictEqual(second['eventLogSignature']);
    });

    it('should give a different signature for a swapped order', async () => {
      const observer = new EventLogObserver();
      const first = await stopAfter(observer, client => {
        client.request('GET', 'https://shop.com/api');
        client.console('log', 'loaded');
      });
      const swapped = await stopAfter(observer, client => {
        client.console('log', 'loaded');
        client.request('GET', 'https://shop.com/api');
      });

      expect(first['eventLogSignature']).not.toStrictEqual(swapped['eventLogSignature']);
    });

    it('should write the kept entries into a file named like the HAR files', async () => {
      vi.spyOn(Logger, 'warning').mockImplementation(() => {});
      const observer = new EventLogObserver({outputDir: path.join(outputDir, 'event-logs'), filePrefix: 'step', maxEvents: 2});
      const accumulator = await stopAfter(observer, client => {
        client.navigate('https://shop.com/?session=1');
        client.console('error', 'failed');
        client.request('GET', 'https://shop.com/api');
      });

      const file = String(accumulator['eventLogFile']);
      const entries: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
      expect(file).toMatch(/event-logs\/step-[^:]+-1\.json$/);
      expect({valid: isEventLogEntryList(entries), entries}).toStrictEqual({
        valid: true,
        entries: [{kind: 'navigation', text: 'https://shop.com/'}, {kind: 'console', text: 'error:failed'}],
      });
      expect(accumulator['eventLogSignature']).toStrictEqual(computeEventLogSignature([
        {kind: 'navigation', text: 'https://shop.com/'}, {kind: 'console', text: 'error:failed'},
      ]));
    });

    it('should name the file eventLog by default and count up', async () => {
      const observer = new EventLogObserver({outputDir});
      await stopAfter(observer, client => {
        client.console('log', 'first');
      });
      const accumulator = await stopAfter(observer, client => {
        client.console('log', 'second');
      });

      expect(path.basename(String(accumulator['eventLogFile']))).toMatch(/^eventLog-.+-2\.json$/);
    });

    it('should not write a file without outputDir', async () => {
      const accumulator = await stopAfter(new EventLogObserver(), client => {
        client.console('log', 'loaded');
      });

      expect(accumulator).not.toHaveProperty('eventLogFile');
    });
  });
});
