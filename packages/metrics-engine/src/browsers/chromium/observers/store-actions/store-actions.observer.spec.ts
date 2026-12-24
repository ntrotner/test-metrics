/* eslint-disable @typescript-eslint/naming-convention -- metric names and page globals are fixed by the shim */
import vm from 'node:vm';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import type CDP from 'chrome-remote-interface';
import {
  classifyMetric,
  ignoredMetrics,
} from '@test-metrics/presenters';
import {
  Logger,
  md5,
} from '@test-metrics/core';
import {
  ChromiumCDPFixture,
} from '../../chromium.client.fixture';
import {
  nativeChromiumPlugins,
} from '../../plugins';
import {
  nativeChromiumObservers,
} from '..';

type Callback = (...arguments_: unknown[]) => void;

/**
 * Empty page, whose store dispatches through the DevTools extension the shim defines
 */
function createPage(globals: Record<string, unknown> = {}) {
  const context = vm.createContext({...globals});
  context['window'] = context;

  return {
    context,
    dispatch(action: unknown) {
      context['action'] = action;
      vm.runInContext('window.__REDUX_DEVTOOLS_EXTENSION__.connect().send(action, {secret: true})', context);
    },
  };
}

describe('Store actions observer', () => {
  let client: ChromiumCDPFixture;
  let cdp: CDP.Client;

  beforeEach(() => {
    client = new ChromiumCDPFixture();
    cdp = client.client;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const evaluateIn = (page: ReturnType<typeof createPage>) => {
    client.send.mockImplementation((_command: string, parameters: {expression: string}, callback: Callback) => {
      callback(false, {result: {type: 'object', value: structuredClone(vm.runInContext(parameters.expression, page.context)) as unknown}});
    });
  };

  it('should emit zero metrics on start with the default options', async () => {
    const page = createPage();
    evaluateIn(page);
    const observer = new nativeChromiumObservers.storeActions();
    const start: Record<string, string | number> = {};

    await observer.onStart(start, cdp);

    expect({name: observer.name, plugins: observer.plugins, start}).toStrictEqual({
      name: 'storeActions',
      plugins: [nativeChromiumPlugins.storeActionsScriptPlugin],
      start: {
        'storeActions:count': 0,
        'storeActions:sequence': '',
        'storeActions:payloadDigest': md5(''),
        'storeActions:dropped': 0,
      },
    });
  });

  it('should read the actions cumulatively since the latest start', async () => {
    const page = createPage();
    evaluateIn(page);
    const observer = new nativeChromiumObservers.storeActions();
    const sampling: Record<string, string | number> = {};
    const stop: Record<string, string | number> = {};

    await observer.onStart({}, cdp);
    page.dispatch({type: 'user/load', id: 1});
    await observer.onSampling(sampling, cdp);
    page.dispatch('[Todo] add');
    await observer.onStop(stop, cdp);

    expect({sampling, stop}).toStrictEqual({
      sampling: {
        'storeActions:count': 1,
        'storeActions:count:user_load': 1,
        'storeActions:sequence': 'user_load',
        'storeActions:payloadDigest': md5('user_load\u0000{"id":1}'),
        'storeActions:dropped': 0,
      },
      stop: {
        'storeActions:count': 2,
        'storeActions:count:user_load': 1,
        'storeActions:count:_Todo__add': 1,
        'storeActions:sequence': 'user_load,_Todo__add',
        'storeActions:payloadDigest': md5('user_load\u0000{"id":1}\u0000_Todo__add\u0000'),
        'storeActions:dropped': 0,
      },
    });
  });

  it('should reset the actions and the overflow on start', async () => {
    const page = createPage();
    evaluateIn(page);
    const observer = new nativeChromiumObservers.storeActions({payload: 'none'});
    const restart: Record<string, string | number> = {};
    const stop: Record<string, string | number> = {};

    await observer.onStart({}, cdp);
    page.dispatch({type: 'before'});
    vm.runInContext('window.__performanceReporterStoreActions.overflow = 3', page.context);
    await observer.onStart(restart, cdp);
    page.dispatch({type: 'after'});
    await observer.onStop(stop, cdp);

    expect({restart, stop}).toStrictEqual({
      restart: {'storeActions:count': 0, 'storeActions:sequence': '', 'storeActions:dropped': 0},
      stop: {
        'storeActions:count': 1, 'storeActions:count:after': 1, 'storeActions:sequence': 'after', 'storeActions:dropped': 0,
      },
    });
  });

  it('should merge a partial override with the defaults and count the overflow as dropped', async () => {
    const page = createPage();
    evaluateIn(page);
    const observer = new nativeChromiumObservers.storeActions({ignoreTypes: ['@ngrx/*'], maxActions: 1});
    const stop: Record<string, string | number> = {};

    await observer.onStart({}, cdp);
    page.dispatch({type: '@ngrx/store/init'});
    page.dispatch({type: 'a'});
    page.dispatch({type: 'b'});
    vm.runInContext('window.__performanceReporterStoreActions.overflow = 2', page.context);
    await observer.onStop(stop, cdp);

    expect(stop).toStrictEqual({
      'storeActions:count': 2,
      'storeActions:count:a': 1,
      'storeActions:count:b': 1,
      'storeActions:sequence': 'a',
      'storeActions:payloadDigest': md5('a\u0000'),
      'storeActions:dropped': 3,
    });
  });

  it('should leave the accumulator untouched if the evaluation fails or the shim is missing', async () => {
    const accumulators = {failed: {}, missing: {}};
    const observer = new nativeChromiumObservers.storeActions();
    client.send.mockImplementationOnce((_command: string, _parameters: unknown, callback: Callback) => {
      callback(new Error('Target closed'));
    });

    await observer.onStart(accumulators.failed, cdp);
    evaluateIn(createPage());
    await observer.onSampling(accumulators.missing, cdp);

    expect(accumulators).toStrictEqual({failed: {}, missing: {}});
  });

  it('should leave the accumulator untouched if the buffer is malformed', async () => {
    const page = createPage({__performanceReporterStoreActions: {actions: [{type: 1}], overflow: 0}});
    evaluateIn(page);
    const accumulator = {};

    await new nativeChromiumObservers.storeActions().onStop(accumulator, cdp);

    expect(accumulator).toStrictEqual({});
  });

  it('should warn once about a foreign extension or unreadable payloads', async () => {
    const warning = vi.spyOn(Logger, 'warning').mockImplementation(() => {});
    const page = createPage({__REDUX_DEVTOOLS_EXTENSION__: {connect: () => ({send() {}})}});
    evaluateIn(page);
    const observer = new nativeChromiumObservers.storeActions();

    await observer.onStart({}, cdp);
    await observer.onSampling({}, cdp);
    await observer.onStop({}, cdp);

    expect(warning).toHaveBeenCalledTimes(1);
    expect(warning.mock.calls[0]?.[0]).toMatch(/storeActions/);
  });

  it('should not warn about a clean buffer', async () => {
    const warning = vi.spyOn(Logger, 'warning').mockImplementation(() => {});
    evaluateIn(createPage());
    const observer = new nativeChromiumObservers.storeActions();

    await observer.onStart({}, cdp);
    await observer.onStop({}, cdp);

    expect(warning).not.toHaveBeenCalled();
  });

  it('should classify the count as cumulative and not compare the dropped actions', () => {
    expect({
      count: classifyMetric('storeActions:count'),
      dropped: ignoredMetrics.has('storeActions:dropped'),
    }).toStrictEqual({count: 'cumulative', dropped: true});
  });
});
