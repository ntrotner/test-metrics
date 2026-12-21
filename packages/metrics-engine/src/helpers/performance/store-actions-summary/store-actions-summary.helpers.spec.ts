/* eslint-disable @typescript-eslint/naming-convention -- the metric names of the storeActions observer */
import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  type StoreActionsSummaryOptions,
} from './store-actions-summary.interfaces';
import {
  maxTypeLength,
  summarizeStoreActions,
} from '.';

describe('Store actions summary', () => {
  const withoutPayload: StoreActionsSummaryOptions = {
    ignoreTypes: [],
    payload: 'none',
    maxActions: 200,
    maxTypes: 50,
  };

  it('counts the actions in total and per type, in the order they were sent', () => {
    expect(summarizeStoreActions([{type: 'user/load'}, {type: 'user/loaded', payload: '{"id":1}'}, {type: 'user/load'}], withoutPayload)).toStrictEqual({
      'storeActions:count': 3,
      'storeActions:count:user_load': 2,
      'storeActions:count:user_loaded': 1,
      'storeActions:sequence': 'user_load,user_loaded,user_load',
      'storeActions:dropped': 0,
    });
  });

  it('counts types that sanitise to the same name under that name, and keeps every separator out of the sequence', () => {
    expect(summarizeStoreActions([{type: '[Cart] add,item'}, {type: '[Cart]_add_item'}, {type: '<b>x</b>'}], withoutPayload)).toStrictEqual({
      'storeActions:count': 3,
      'storeActions:count:_Cart__add_item': 2,
      'storeActions:count:_b_x__b_': 1,
      'storeActions:sequence': '_Cart__add_item,_Cart__add_item,_b_x__b_',
      'storeActions:dropped': 0,
    });
  });

  it('cuts a forged long type after sanitising, so the metric names stay bounded', () => {
    const type = `${'<'.repeat(maxTypeLength)}tail`;
    expect(summarizeStoreActions([{type}], withoutPayload)).toStrictEqual({
      'storeActions:count': 1,
      [`storeActions:count:${'_'.repeat(maxTypeLength)}`]: 1,
      'storeActions:sequence': '_'.repeat(maxTypeLength),
      'storeActions:dropped': 0,
    });
  });

  it('leaves out the types matching a glob of ignoreTypes, before sanitising', () => {
    expect(summarizeStoreActions([{type: '@ngrx/store/init'}, {type: 'user/load'}, {type: '@ngrx/effects/init'}], {...withoutPayload, ignoreTypes: ['@ngrx/*']})).toStrictEqual({
      'storeActions:count': 1,
      'storeActions:count:user_load': 1,
      'storeActions:sequence': 'user_load',
      'storeActions:dropped': 0,
    });
  });

  it('bounds the sequence by maxActions and the per-type counts by maxTypes, counting each left out action once', () => {
    const actions = [{type: 'a'}, {type: 'b'}, {type: 'c'}, {type: 'a'}, {type: 'c'}];

    expect(summarizeStoreActions(actions, {...withoutPayload, maxActions: 3, maxTypes: 2})).toStrictEqual({
      'storeActions:count': 5,
      'storeActions:count:a': 2,
      'storeActions:count:b': 1,
      'storeActions:sequence': 'a,b,c',
      'storeActions:dropped': 3,
    });
  });

  describe('payload digest', () => {
    const withPayload: StoreActionsSummaryOptions = {...withoutPayload, payload: 'hash'};
    const digestOf = (actions: Array<{type: string; payload?: string}>) => summarizeStoreActions(actions, withPayload)['storeActions:payloadDigest'];

    it('digests the sanitised types and payloads in order with md5', () => {
      expect(digestOf([{type: 'user/load'}, {type: 'user/loaded', payload: '{"id":1}'}])).toBe('910bc7e176d512f8d3b3a47d27ddc7b1');
    });

    it('digests no actions as the md5 of the empty string', () => {
      expect(digestOf([])).toBe('d41d8cd98f00b204e9800998ecf8427e');
    });

    it('changes with the order and with a payload, but not with an ignored action', () => {
      const digest = digestOf([{type: 'a', payload: '1'}, {type: 'b'}]);

      expect({
        reordered: digestOf([{type: 'b'}, {type: 'a', payload: '1'}]) === digest,
        payloadChanged: digestOf([{type: 'a', payload: '2'}, {type: 'b'}]) === digest,
        payloadMoved: digestOf([{type: 'a'}, {type: 'b', payload: '1'}]) === digest,
        ignored: summarizeStoreActions([{type: 'a', payload: '1'}, {type: 'skip'}, {type: 'b'}], {...withPayload, ignoreTypes: ['skip']})['storeActions:payloadDigest'] === digest,
      }).toStrictEqual({
        reordered: false, payloadChanged: false, payloadMoved: false, ignored: true,
      });
    });

    it('omits the digest when the payload option is none', () => {
      expect(Object.keys(summarizeStoreActions([{type: 'a', payload: '1'}], withoutPayload))).not.toContain('storeActions:payloadDigest');
    });
  });
});
