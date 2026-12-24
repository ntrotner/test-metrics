import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  eventLogKinds,
  isEventLogEntry,
  isEventLogEntryList,
  isEventLogKind,
} from '.';

describe('Event log guards', () => {
  describe('isEventLogKind', () => {
    it('should accept every listed kind', () => {
      expect(eventLogKinds.filter(kind => isEventLogKind(kind))).toStrictEqual(['console', 'error', 'navigation', 'request']);
    });

    it.each([
      ['another string', 'warning'],
      ['an inherited key', 'toString'],
      ['a number', 1],
      ['undefined', undefined],
    ])('should reject %s', (_, value) => {
      expect(isEventLogKind(value)).toBe(false);
    });
  });

  describe('isEventLogEntry', () => {
    it('should accept a kind and a text', () => {
      expect(isEventLogEntry({kind: 'request', text: 'GET https://example.com/'})).toBe(true);
    });

    it.each([
      ['null', null],
      ['a string', 'console:log'],
      ['an unknown kind', {kind: 'warning', text: 'x'}],
      ['a missing text', {kind: 'console'}],
      ['a numeric text', {kind: 'console', text: 1}],
    ])('should reject %s', (_, value) => {
      expect(isEventLogEntry(value)).toBe(false);
    });
  });

  describe('isEventLogEntryList', () => {
    it.each([
      ['an empty list', []],
      ['a list of entries', [{kind: 'console', text: 'log:a'}, {kind: 'error', text: 'Error: b'}]],
    ])('should accept %s', (_, value) => {
      expect(isEventLogEntryList(value)).toBe(true);
    });

    it.each([
      ['an object', {kind: 'console', text: 'log:a'}],
      ['a list with an invalid entry', [{kind: 'console', text: 'log:a'}, {kind: 'console'}]],
    ])('should reject %s', (_, value) => {
      expect(isEventLogEntryList(value)).toBe(false);
    });
  });
});
