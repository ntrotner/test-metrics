/* eslint-disable unicorn/prefer-event-target -- mirrors Playwright's CDP session, which is an EventEmitter */
import {
  EventEmitter,
} from 'node:events';
import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import {
  resolveConditions,
} from '@test-metrics/core';
import {
  ChromiumSessionClient,
  createCdpSessionClient,
  createRecordingClient,
} from './chromium-session.client';
import {
  playwrightTargetType,
} from './chromium-session.consts';
import {
  isCdpSessionLike,
} from './chromium-session.guards';
import {
  nativeChromiumObservers,
} from './observers';

/**
 * CDP session like Playwright's, which answers commands from a map
 */
class SessionFixture extends EventEmitter {
  public send = vi.fn(async (method: string, _parameters?: Record<string, unknown>): Promise<unknown> => {
    if (method === 'Failing.command') {
      throw new Error('Target closed');
    }

    return {method};
  });
}

describe('CDP session client', () => {
  let session: SessionFixture;

  beforeEach(() => {
    session = new SessionFixture();
  });

  it('should send commands as promise or with a callback', async () => {
    const client = createCdpSessionClient(session);

    await expect(client.send('Performance.getMetrics')).resolves.toStrictEqual({method: 'Performance.getMetrics'});
    const callback = vi.fn();
    // eslint-disable-next-line @typescript-eslint/no-confusing-void-expression -- asserts that the callback form returns nothing
    expect(client.send('Runtime.evaluate', {expression: '1'}, callback)).toBeUndefined();
    // @ts-expect-error -- an unknown command, which the session rejects
    client.send('Failing.command', callback);
    await new Promise(setImmediate);

    expect(session.send).toHaveBeenCalledWith('Runtime.evaluate', {expression: '1'});
    expect(callback).toHaveBeenCalledWith(false, {method: 'Runtime.evaluate'});
    expect(callback).toHaveBeenCalledWith(true, new Error('Target closed'));
  });

  it('should send domain commands and subscribe to domain events', async () => {
    const client = createCdpSessionClient(session);
    const listener = vi.fn();

    await client.Profiler.setSamplingInterval({interval: 100});
    await client.Profiler.start();
    const unsubscribe = client.Network.requestWillBeSent(listener);
    session.emit('Network.requestWillBeSent', {requestId: '1'});
    unsubscribe();
    session.emit('Network.requestWillBeSent', {requestId: '2'});

    expect(session.send).toHaveBeenCalledWith('Profiler.setSamplingInterval', {interval: 100});
    expect(session.send).toHaveBeenCalledWith('Profiler.start', undefined);
    expect(listener.mock.calls).toStrictEqual([[{requestId: '1'}]]);
  });

  it('should subscribe with on and not look like a promise', async () => {
    const client = createCdpSessionClient(session);
    const listener = vi.fn();

    client.on('disconnect', listener);
    session.emit('disconnect');

    expect(listener).toHaveBeenCalled();
    expect(Reflect.get(client, 'then')).toBeUndefined();
    await expect(Promise.resolve(client)).resolves.toBe(client);
  });

  it('should not alter the prototype of objects when updating a target', () => {
    const developmentTools = new ChromiumSessionClient();
    developmentTools.updateTarget('__proto__', {url: 'https://polluted.com'});

    expect(Reflect.get({}, 'url')).toBeUndefined();
  });

  it('should measure added targets without discovering any', async () => {
    const developmentTools = new ChromiumSessionClient();
    session.send.mockImplementation(async () => ({metrics: [{name: 'JSHeapUsedSize', value: 10}]}));
    developmentTools.addTarget({id: 'page-1', type: 'page', url: 'about:blank'}, createCdpSessionClient(session));
    developmentTools.updateTarget('page-1', {url: 'https://example.com'});
    developmentTools.updateTarget('unknown', {url: 'https://unknown.com'});

    await developmentTools.connect();
    const metrics = await developmentTools.getMetric(new nativeChromiumObservers.usedJsHeapSize(), 'onStop');

    expect(metrics).toStrictEqual([{
      metric: {usedJsHeapSize: 10}, id: 'page-1', type: 'page', url: 'https://example.com',
    }]);
  });

  it('should run observers that only evaluate on the pages and not on the recording target', async () => {
    const developmentTools = new ChromiumSessionClient();
    developmentTools.addTarget({id: 'page-1', type: 'page', url: 'https://example.com'}, createCdpSessionClient(session));
    developmentTools.addTarget({id: 'playwright', type: playwrightTargetType, url: ''}, createCdpSessionClient(new SessionFixture()));

    await developmentTools.connect();
    const metrics = await developmentTools.getMetric({
      name: 'evaluateProbe',
      capabilities: ['evaluate'],
      plugins: [],
      async onStart() {},
      async onSampling() {},
      async onStop(accumulator) {
        accumulator['probe'] = 1;
      },
    }, 'onStop');

    expect(metrics).toStrictEqual([{
      metric: {probe: 1}, id: 'page-1', type: 'page', url: 'https://example.com',
    }]);
  });

  it('should throttle pages with the conditions', async () => {
    const developmentTools = new ChromiumSessionClient(resolveConditions({cpuSlowdown: 4}));

    await developmentTools.throttlePage(createCdpSessionClient(session), 'https://example.com');
    await new ChromiumSessionClient().throttlePage(createCdpSessionClient(session), 'https://example.com');

    expect(session.send.mock.calls).toStrictEqual([['Emulation.setCPUThrottlingRate', {rate: 4}]]);
  });

  it('should accept a session with send, on and off', () => {
    expect(isCdpSessionLike(session)).toBe(true);
    expect(isCdpSessionLike({send() {}, on() {}, off() {}})).toBe(true);
  });

  it.each([
    ['undefined', undefined],
    ['null', null],
    ['a function', () => undefined],
    ['a session without off', {send() {}, on() {}}],
    ['a session whose send is no function', {send: 'Runtime.evaluate', on() {}, off() {}}],
  ])('should reject %s as session', (_, value) => {
    expect(isCdpSessionLike(value)).toBe(false);
  });

  it('should measure only the observers of Playwright recordings on the Playwright target', async () => {
    const developmentTools = new ChromiumSessionClient();
    developmentTools.addTarget({id: 'recording', type: playwrightTargetType, url: ''}, createRecordingClient());

    const recordings = await developmentTools.getMetric(new nativeChromiumObservers.requestTiming(), 'onStop');
    const pages = await developmentTools.getMetric(new nativeChromiumObservers.usedJsHeapSize(), 'onStop');

    expect(recordings.map(target => [target.id, target.type])).toStrictEqual([['recording', playwrightTargetType]]);
    expect(pages).toStrictEqual([]);
  });
});
