/* eslint-disable @typescript-eslint/naming-convention -- the keys are paths of the application state */
import {
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';
import type CDP from 'chrome-remote-interface';
import {
  ChromiumCDPFixture,
  type SendCallback,
} from '../../chromium.client.fixture';
import {
  nativeChromiumObservers,
} from '..';

const state = {
  user: {name: 'Ada', admin: false},
  items: [{id: 1}, {id: 2}],
  flags: {newCheckout: true},
};

describe('App state observer', () => {
  let client: ChromiumCDPFixture;
  let cdp: CDP.Client;

  beforeEach(() => {
    client = new ChromiumCDPFixture();
    cdp = client.client;
  });

  const evaluateTo = (response: unknown) => {
    client.send.mockImplementation((_command: string, _parameters: unknown, callback: SendCallback) => {
      callback(false, response);
    });
  };

  it('should write the flattened state as prefixed strings on stop', async () => {
    evaluateTo({result: {type: 'object', value: state}});
    const observer = new nativeChromiumObservers.appState({expression: 'window.__appState'});
    const accumulator: Record<string, string | number> = {existing: 1};

    await observer.onStop(accumulator, cdp);

    expect({name: observer.name, plugins: observer.plugins}).toStrictEqual({name: 'appState', plugins: []});
    expect(client.send.mock.calls.map(([command, parameters]: unknown[]) => [command, parameters])).toStrictEqual([
      ['Runtime.evaluate', {expression: 'window.__appState', returnByValue: true}],
    ]);
    expect(accumulator).toStrictEqual({
      existing: 1,
      'appState:user.name': 'Ada',
      'appState:user.admin': 'false',
      'appState:items.0.id': '1',
      'appState:items.1.id': '2',
      'appState:flags.newCheckout': 'true',
    });
  });

  it('should be registered as the first native Chromium observer', () => {
    expect(Object.keys(nativeChromiumObservers).slice(0, 2)).toStrictEqual(['allPerformanceMetrics', 'appState']);
  });

  it('should do nothing on start and sampling', async () => {
    evaluateTo({result: {type: 'object', value: state}});
    const observer = new nativeChromiumObservers.appState({expression: 'window.__appState'});
    const accumulator = {};

    await observer.onStart(accumulator, cdp);
    await observer.onSampling(accumulator, cdp);

    expect({accumulator, calls: client.send.mock.calls.length}).toStrictEqual({accumulator: {}, calls: 0});
  });

  it('should not evaluate anything without an expression', async () => {
    evaluateTo({result: {type: 'object', value: state}});
    const accumulator = {};

    await new nativeChromiumObservers.appState().onStop(accumulator, cdp);

    expect({accumulator, calls: client.send.mock.calls.length}).toStrictEqual({accumulator: {}, calls: 0});
  });

  it.each([
    ['an exception in the page', {result: {type: 'object'}, exceptionDetails: {text: 'Uncaught'}}],
    ['a result that is not an object', {result: {type: 'number', value: 3}}],
    ['a null result', {result: {type: 'object', subtype: 'null', value: null}}],
  ])('should write no keys on %s', async (_case, response) => {
    evaluateTo(response);
    const accumulator = {};

    await new nativeChromiumObservers.appState({expression: 'window.__appState'}).onStop(accumulator, cdp);

    expect(accumulator).toStrictEqual({});
  });

  it('should write no keys if the protocol fails', async () => {
    client.send.mockImplementation((_command: string, _parameters: unknown, callback: SendCallback) => {
      callback(true);
    });
    const accumulator = {};

    await new nativeChromiumObservers.appState({expression: 'window.__appState'}).onStop(accumulator, cdp);

    expect(accumulator).toStrictEqual({});
  });

  it('should honour the caps and a custom prefix', async () => {
    evaluateTo({
      result: {
        type: 'object', value: {
          a: 1, b: {c: {d: 2}}, e: 3, f: 4,
        },
      },
    });
    const accumulator = {};

    await new nativeChromiumObservers.appState({
      expression: 'window.__appState', prefix: 'store', maxPaths: 2, maxDepth: 2,
    }).onStop(accumulator, cdp);

    expect(accumulator).toStrictEqual({'store:a': '1', 'store:e': '3'});
  });
});
