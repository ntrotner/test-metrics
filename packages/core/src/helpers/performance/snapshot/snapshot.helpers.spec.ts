import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  snapshotByteSize,
} from './snapshot.helpers';

describe('snapshotByteSize', () => {
  it('should count the size of a snapshot in UTF-8 bytes of its JSON, not in characters', () => {
    expect([snapshotByteSize('abc'), snapshotByteSize('€'), snapshotByteSize({a: [1]})]).toStrictEqual([5, 5, 9]);
  });
});
