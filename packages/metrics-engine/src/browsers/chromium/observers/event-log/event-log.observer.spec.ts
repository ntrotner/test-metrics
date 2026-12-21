import {
  describe,
  expect,
  it,
} from 'vitest';
import {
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

describe('Event log observer', () => {
  it('should be registered as eventLog', () => {
    expect(new nativeChromiumObservers.eventLog().name).toStrictEqual('eventLog');
  });

  it('should keep the entries of all kinds in arrival order', async () => {
    const observer = new EventLogObserver();
    const client = createClient();

    await observer.onStart({}, client.cdp);
    client.request('get', 'https://shop.com/api?session=1');
    client.navigate('https://shop.com/cart#top');
    client.console('error', 'failed', 42);
    client.exception('TypeError: x is undefined\n    at main.js:1:1');

    expect(observer['windows'].get(client.cdp)?.entries).toStrictEqual([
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

    expect({sampled, stopped}).toStrictEqual({
      sampled: {
        totalEventLogEvents: 3, totalConsoleErrors: 1, totalPageErrors: 1, totalNavigations: 0,
      },
      stopped: {
        totalEventLogEvents: 5, totalConsoleErrors: 1, totalPageErrors: 1, totalNavigations: 1,
      },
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
    const observer = new EventLogObserver({urlFilter: '*shop.com*'});
    const client = createClient();

    await observer.onStart({}, client.cdp);
    client.request('GET', 'https://ads.net/pixel');
    client.request('GET', 'https://shop.com/api');
    client.navigate('https://ads.net/frame');
    client.navigate('https://shop.com/');
    client.console('log', 'from ads.net');
    client.exception('Error: ads.net');

    expect(observer['windows'].get(client.cdp)?.entries).toStrictEqual([
      {kind: 'request', text: 'GET https://shop.com/api'},
      {kind: 'navigation', text: 'https://shop.com/'},
      {kind: 'console', text: 'log:from ads.net'},
      {kind: 'error', text: 'Error: ads.net'},
    ]);
  });

  it('should ignore navigations of sub-frames', async () => {
    const observer = new EventLogObserver();
    const client = createClient();
    const accumulator: Metric = {};

    await observer.onStart({}, client.cdp);
    client.navigate('https://ads.net/frame', 'main-frame');
    await observer.onStop(accumulator, client.cdp);

    expect({entries: observer['windows'].get(client.cdp)?.entries, navigations: accumulator['totalNavigations']}).toStrictEqual({entries: [], navigations: 0});
  });

  it('should reset the window on start without subscribing again', async () => {
    const observer = new EventLogObserver();
    const client = createClient();
    const accumulator: Metric = {};

    await observer.onStart({}, client.cdp);
    client.console('error', 'previous step');
    await observer.onStart({}, client.cdp);
    client.console('log', 'this step');
    await observer.onStop(accumulator, client.cdp);

    expect({
      entries: observer['windows'].get(client.cdp)?.entries,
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
    const observer = new EventLogObserver();
    const first = createClient();
    const second = createClient();

    await observer.onStart({}, first.cdp);
    await observer.onStart({}, second.cdp);
    first.console('log', 'first');
    second.request('GET', 'https://shop.com/');

    expect([observer['windows'].get(first.cdp)?.entries, observer['windows'].get(second.cdp)?.entries]).toStrictEqual([
      [{kind: 'console', text: 'log:first'}],
      [{kind: 'request', text: 'GET https://shop.com/'}],
    ]);
  });

  it('should normalise the text with the configured rules', async () => {
    const observer = new EventLogObserver({normalize: [{pattern: /id=\d+/, replacement: 'id=<n>'}]});
    const client = createClient();

    await observer.onStart({}, client.cdp);
    client.console('log', 'user id=12', 'order id=34');

    expect(observer['windows'].get(client.cdp)?.entries).toStrictEqual([{kind: 'console', text: 'log:user id=<n> order id=<n>'}]);
  });

  it('should describe console arguments without a value by their description', async () => {
    const observer = new EventLogObserver();
    const client = createClient();

    await observer.onStart({}, client.cdp);
    client.console('log', null, undefined, {cart: 1});

    expect(observer['windows'].get(client.cdp)?.entries).toStrictEqual([{kind: 'console', text: 'log:null undefined object'}]);
  });
});
