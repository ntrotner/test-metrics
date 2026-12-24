/* eslint-disable @typescript-eslint/naming-convention -- the paths are the dotted keys of a flattened state */
import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  diffState,
  isEmptyStateDiff,
  maskState,
} from '.';

describe('Diff state', () => {
  it('should sort added, removed and changed paths by code unit', () => {
    const baseline = {
      'user.name': 'Ada', 'flags.beta': 'false', 'b.removed': 'x', 'a.removed': 'y',
    };
    const current = {
      'user.name': 'Ada', 'flags.beta': 'true', 'items.1.id': '2', 'items.0.id': '1',
    };

    const diff = diffState(baseline, current);

    expect({
      diff,
      addedOrder: Object.keys(diff.added),
      removedOrder: Object.keys(diff.removed),
    }).toStrictEqual({
      diff: {
        added: {'items.0.id': '1', 'items.1.id': '2'},
        removed: {'a.removed': 'y', 'b.removed': 'x'},
        changed: {'flags.beta': {before: 'false', after: 'true'}},
      },
      addedOrder: ['items.0.id', 'items.1.id'],
      removedOrder: ['a.removed', 'b.removed'],
    });
  });

  it('should drop ignored paths from both sides, with a star crossing dots', () => {
    const baseline = {'session.id': 'a', 'session.started.at': '1', count: '1'};
    const current = {'session.id': 'b', 'session.expires': '2', count: '2'};

    expect(diffState(baseline, current, {ignorePaths: ['session.*']})).toStrictEqual({
      added: {},
      removed: {},
      changed: {count: {before: '1', after: '2'}},
    });
  });

  it('should replace masked values by the placeholder of the first matching glob', () => {
    const snapshot = {'user.lastSeen': '2026-12-21', 'user.id': '42', count: '1'};

    expect(maskState(snapshot, {maskPaths: {'user.last*': '<date>', 'user.*': '<user>'}})).toStrictEqual({
      count: '1',
      'user.id': '<user>',
      'user.lastSeen': '<date>',
    });
  });

  it('should mask secrets by path segment by default, never by value', () => {
    const snapshot = {
      'auth.accessToken': 'abc', 'user.Password': 'hunter2', 'headers.API_KEY': 'k', 'headers.x-api-key': 'k', note: 'my token is abc',
    };

    expect(maskState(snapshot, {})).toStrictEqual({
      'auth.accessToken': '[masked]',
      'headers.API_KEY': '[masked]',
      'headers.x-api-key': '[masked]',
      note: 'my token is abc',
      'user.Password': '[masked]',
    });
  });

  it('should let explicit masks outrank the default secret mask', () => {
    expect(maskState({'auth.token': 'abc'}, {maskPaths: {'auth.*': '<auth>'}})).toStrictEqual({'auth.token': '<auth>'});
  });

  it('should replace the secret pattern by a RegExp or turn it off with false', () => {
    const snapshot = {'auth.token': 'abc', 'user.email': 'ada@example.com'};

    expect({
      replaced: maskState(snapshot, {secretPattern: /^email$/gi}),
      replacedAgain: maskState(snapshot, {secretPattern: /^email$/gi}),
      disabled: maskState(snapshot, {secretPattern: false}),
    }).toStrictEqual({
      replaced: {'auth.token': 'abc', 'user.email': '[masked]'},
      replacedAgain: {'auth.token': 'abc', 'user.email': '[masked]'},
      disabled: snapshot,
    });
  });

  it('should see no change in a value masked on both sides', () => {
    const diff = diffState({'auth.token': 'old', 'user.id': '1'}, {'auth.token': 'rotated', 'user.id': '2'}, {maskPaths: {'user.id': '<id>'}});

    expect({diff, empty: isEmptyStateDiff(diff)}).toStrictEqual({
      diff: {added: {}, removed: {}, changed: {}},
      empty: true,
    });
  });

  it('should tell an empty diff of identical states from a non-empty one', () => {
    const state = {'flags.beta': 'true', 'items.0.id': '1'};

    expect({
      identical: isEmptyStateDiff(diffState(state, {...state})),
      added: isEmptyStateDiff(diffState({}, state)),
      removed: isEmptyStateDiff(diffState(state, {})),
      changed: isEmptyStateDiff(diffState(state, {...state, 'flags.beta': 'false'})),
    }).toStrictEqual({
      identical: true, added: false, removed: false, changed: false,
    });
  });

  it('should leave its arguments unchanged', () => {
    const baseline = {'auth.token': 'old', 'session.id': 'a', count: '1'};
    const current = {'auth.token': 'new', 'session.id': 'b', count: '2'};
    const options = {ignorePaths: ['session.*'], maskPaths: {count: '<count>'}};

    diffState(baseline, current, options);
    maskState(current, options);

    expect({baseline, current, options}).toStrictEqual({
      baseline: {'auth.token': 'old', 'session.id': 'a', count: '1'},
      current: {'auth.token': 'new', 'session.id': 'b', count: '2'},
      options: {ignorePaths: ['session.*'], maskPaths: {count: '<count>'}},
    });
  });
});
