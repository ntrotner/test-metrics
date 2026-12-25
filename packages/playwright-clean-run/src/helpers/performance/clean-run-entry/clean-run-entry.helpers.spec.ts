import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  distinctEntries,
} from '.';

describe('distinctEntries', () => {
  it('should sort by kind, then by text in code units', () => {
    expect(distinctEntries([
      {kind: 'page-error', text: 'a'},
      {kind: 'console-error', text: 'ä'},
      {kind: 'console-error', text: 'b'},
      {kind: 'console-error', text: 'B'},
    ])).toStrictEqual([
      {kind: 'console-error', text: 'B'},
      {kind: 'console-error', text: 'b'},
      {kind: 'console-error', text: 'ä'},
      {kind: 'page-error', text: 'a'},
    ]);
  });

  it('should keep one of equal entries and equal texts of different kinds', () => {
    expect(distinctEntries([
      {kind: 'page-error', text: 'a'},
      {kind: 'console-error', text: 'a'},
      {kind: 'page-error', text: 'a'},
    ])).toStrictEqual([
      {kind: 'console-error', text: 'a'},
      {kind: 'page-error', text: 'a'},
    ]);
  });

  it('should leave its input as it is', () => {
    const entries = [{kind: 'page-error', text: 'b'}, {kind: 'page-error', text: 'a'}] as const;
    distinctEntries(entries);

    expect(entries.map(({text}) => text)).toStrictEqual(['b', 'a']);
  });
});
