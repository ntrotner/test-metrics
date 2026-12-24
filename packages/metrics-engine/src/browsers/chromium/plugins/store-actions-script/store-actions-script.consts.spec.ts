import vm from 'node:vm';
import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  maxTypeLength,
} from '../../../../helpers/performance/store-actions-summary';
import {
  maxBufferedActions,
  maxPayloadDepth,
  maxPayloadLength,
  storeActionsShimSource,
  storeActionsStateKey,
} from './store-actions-script.consts';

/**
 * A page with the shim evaluated into it after the given page script, as the init script does on a new document
 */
function createPage(setup = '') {
  const context = vm.createContext({});
  context['window'] = context;
  vm.runInContext(setup, context);
  vm.runInContext(storeActionsShimSource, context);

  return {
    evaluateShim() {
      vm.runInContext(storeActionsShimSource, context);
    },
    run(source: string): unknown {
      return JSON.parse(String(vm.runInContext(`JSON.stringify((() => {${source}})() ?? null)`, context)));
    },
    state(): unknown {
      return JSON.parse(String(vm.runInContext(`JSON.stringify(window.${storeActionsStateKey})`, context)));
    },
  };
}

describe('Store actions shim', () => {
  it('should record the actions of a store that calls the connection unbound, like NgRx', () => {
    const page = createPage();

    page.run(`
      const {init, send, subscribe, unsubscribe, error} = window.__REDUX_DEVTOOLS_EXTENSION__.connect({name: 'app'});
      const stop = subscribe(() => {});
      init({user: 'secret'});
      send({type: '[User] Load', id: 1}, {user: 'secret'});
      send('[User] Loaded', {user: 'secret'});
      stop();
      unsubscribe();
      error('message');
    `);

    expect(page.state()).toStrictEqual({
      actions: [{type: '[User] Load', payload: '{"id":1}'}, {type: '[User] Loaded'}],
      overflow: 0,
      truncated: 0,
      failed: 0,
      foreign: false,
    });
  });

  it('should record a string action without payload and ignore actions without a string type', () => {
    const page = createPage();

    page.run(`
      const extension = window.__REDUX_DEVTOOLS_EXTENSION__;
      const connection = extension.connect();
      connection.send('plain', {});
      connection.send({payload: 1}, {});
      connection.send({type: 7}, {});
      connection.send(null, {});
      connection.send(undefined, {});
      extension.send(null, {state: true});
      extension.send({type: 'top-level'}, {});
      extension.disconnect();
    `);

    expect(page.state()).toMatchObject({actions: [{type: 'plain'}, {type: 'top-level'}], failed: 0});
  });

  it('should normalise payloads independent of the key order', () => {
    const page = createPage();

    page.run(`
      const {send} = window.__REDUX_DEVTOOLS_EXTENSION__.connect();
      send({type: 'a', payload: {b: 1, a: [2, {d: 3, c: 4}]}, meta: 'm'}, {});
      send({meta: 'm', payload: {a: [2, {c: 4, d: 3}], b: 1}, type: 'a'}, {});
    `);

    expect(page.state()).toMatchObject({
      actions: [
        {type: 'a', payload: '{"meta":"m","payload":{"a":[2,{"c":4,"d":3}],"b":1}}'},
        {type: 'a', payload: '{"meta":"m","payload":{"a":[2,{"c":4,"d":3}],"b":1}}'},
      ],
    });
  });

  it('should mark circular references and describe values JSON has no form for', () => {
    const page = createPage();

    page.run(`
      const shared = {x: 1};
      const payload = {left: shared, right: shared, run: () => {}, big: 10n, missing: undefined, nan: NaN};
      payload.self = payload;
      window.__REDUX_DEVTOOLS_EXTENSION__.connect().send({type: 'cycle', payload}, {});
    `);

    expect(page.state()).toMatchObject({
      actions: [{
        type: 'cycle',
        payload: '{"payload":{"big":"10","left":{"x":1},"nan":"NaN","right":{"x":1},"run":"[Function]","self":"[Circular]"}}',
      }],
      failed: 0,
    });
  });

  it('should cut the payload at the depth bound', () => {
    const page = createPage();

    page.run(`
      let payload = 'leaf';
      for (let level = 0; level < ${maxPayloadDepth + 2}; level++) payload = {next: payload};
      window.__REDUX_DEVTOOLS_EXTENSION__.connect().send({type: 'deep', payload}, {});
    `);

    expect(page.state()).toMatchObject({
      actions: [{type: 'deep', payload: `{"payload":${'{"next":'.repeat(maxPayloadDepth - 1)}"[MaxDepth]"${'}'.repeat(maxPayloadDepth)}`}],
    });
  });

  it('should count a throwing getter as failed without throwing into the store', () => {
    const page = createPage();

    const thrown = page.run(`
      const payload = {ok: 1};
      Object.defineProperty(payload, 'secret', {enumerable: true, get() { throw new Error('no'); }});
      try {
        window.__REDUX_DEVTOOLS_EXTENSION__.connect().send({type: 'getter', payload}, {});
        return false;
      } catch {
        return true;
      }
    `);

    expect({thrown, state: page.state()}).toMatchObject({
      thrown: false,
      state: {actions: [{type: 'getter', payload: '{"payload":{"ok":1,"secret":"[Unreadable]"}}'}], failed: 1},
    });
  });

  it('should cut a large payload and count it as truncated', () => {
    const page = createPage();

    page.run(`
      const {send} = window.__REDUX_DEVTOOLS_EXTENSION__.connect();
      send({type: 'long', payload: 'x'.repeat(${maxPayloadLength * 2})}, {});
      send({type: 'wide', payload: Array.from({length: ${maxPayloadLength * 2}}, (_, index) => index)}, {});
    `);

    expect(page.run(`
      const {actions, truncated} = window.${storeActionsStateKey};
      return {lengths: actions.map(action => action.payload.length <= ${maxPayloadLength}), truncated};
    `)).toStrictEqual({lengths: [true, true], truncated: 2});
  });

  it('should cut a long action type and count it as truncated', () => {
    const page = createPage();

    page.run(`
      const {send} = window.__REDUX_DEVTOOLS_EXTENSION__.connect();
      send('${'t'.repeat(maxTypeLength * 2)}', {});
      send({type: 'short'}, {});
    `);

    expect(page.state()).toMatchObject({actions: [{type: 't'.repeat(maxTypeLength)}, {type: 'short'}], truncated: 1});
  });

  it('should count the actions beyond the buffer as overflow', () => {
    const page = createPage();

    expect(page.run(`
      const {send} = window.__REDUX_DEVTOOLS_EXTENSION__.connect();
      for (let index = 0; index < ${maxBufferedActions + 3}; index++) send('tick', {});
      const {actions, overflow} = window.${storeActionsStateKey};
      return {length: actions.length, overflow};
    `)).toStrictEqual({length: maxBufferedActions, overflow: 3});
  });

  it('should keep the buffer and the extension when it is evaluated again', () => {
    const page = createPage();
    page.run('window.first = window.__REDUX_DEVTOOLS_EXTENSION__; window.first.connect().send(\'before\', {});');

    page.evaluateShim();

    expect({
      same: page.run('return window.first === window.__REDUX_DEVTOOLS_EXTENSION__;'),
      state: page.state(),
    }).toMatchObject({same: true, state: {actions: [{type: 'before'}], foreign: false}});
  });

  it('should keep a foreign extension and flag it', () => {
    const page = createPage();
    const foreignPage = createPage('window.__REDUX_DEVTOOLS_EXTENSION__ = {connect: () => \'foreign\'};');

    expect({
      connection: foreignPage.run('return window.__REDUX_DEVTOOLS_EXTENSION__.connect();'),
      foreign: foreignPage.state(),
      own: page.state(),
    }).toMatchObject({connection: 'foreign', foreign: {foreign: true}, own: {foreign: false}});
  });

  it('should pass enhancers through the compose global and the classic enhancer call', () => {
    const page = createPage();

    expect(page.run(`
      const twice = value => value * 2;
      const increment = value => value + 1;
      const compose = window.__REDUX_DEVTOOLS_EXTENSION_COMPOSE__;
      const enhancer = window.__REDUX_DEVTOOLS_EXTENSION__({name: 'app'});
      return [
        compose(twice, increment)(3),
        compose({name: 'app'})(twice, increment)(3),
        compose()(3),
        enhancer(increment)(3),
      ];
    `)).toStrictEqual([8, 8, 3, 4]);
  });
});
