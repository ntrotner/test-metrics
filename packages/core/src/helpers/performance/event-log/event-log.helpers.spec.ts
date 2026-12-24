import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  compileEventLogRules,
  computeEventLogSignature,
  createEventLogEntry,
  maxEventTextLength,
  normalizeEventText,
  normalizeEventUrl,
  type EventLogEntry,
} from '.';

const consoleEntry: EventLogEntry = {kind: 'console', text: 'log:ready'};
const requestEntry: EventLogEntry = {kind: 'request', text: 'GET https://example.com/'};

describe('Event log helpers', () => {
  describe('computeEventLogSignature', () => {
    it('should hash the empty sequence as md5 of the empty string', () => {
      expect(computeEventLogSignature([])).toStrictEqual('d41d8cd98f00b204e9800998ecf8427e');
    });

    it('should give equal sequences the same signature', () => {
      expect(computeEventLogSignature([consoleEntry, requestEntry])).toStrictEqual(computeEventLogSignature([{...consoleEntry}, {...requestEntry}]));
    });

    it('should change the signature when the order is swapped', () => {
      expect(computeEventLogSignature([consoleEntry, requestEntry])).not.toStrictEqual(computeEventLogSignature([requestEntry, consoleEntry]));
    });

    it('should keep the signature when a rule removes the volatile part', () => {
      const rules = compileEventLogRules([{pattern: /id=\d+/, replacement: 'id=<id>'}]);
      const first = createEventLogEntry({kind: 'console', type: 'log', args: ['id=1']}, rules);
      const second = createEventLogEntry({kind: 'console', type: 'log', args: ['id=2']}, rules);

      expect(computeEventLogSignature([first])).toStrictEqual(computeEventLogSignature([second]));
    });

    it('should change the signature when a text changes', () => {
      expect(computeEventLogSignature([consoleEntry])).not.toStrictEqual(computeEventLogSignature([{kind: 'console', text: 'log:done'}]));
    });
  });

  describe('normalizeEventUrl', () => {
    it.each([
      ['a query', 'https://example.com/page?session=1', 'https://example.com/page'],
      ['a hash', 'https://example.com/page#top', 'https://example.com/page'],
      ['a hash before a query', 'https://example.com/page#top?session=1', 'https://example.com/page'],
      ['about:blank', 'about:blank', 'about:blank'],
      ['an empty string', '', ''],
      ['no valid url', 'not a url?x', 'not a url'],
    ])('should cut %s', (_, url, expected) => {
      expect(normalizeEventUrl(url)).toStrictEqual(expected);
    });
  });

  describe('normalizeEventText', () => {
    it('should replace every literal match of a string pattern', () => {
      const rules = compileEventLogRules([{pattern: 'id.1', replacement: '<id>'}]);

      expect(normalizeEventText('id.1 idx1 id.1', rules)).toStrictEqual('<id> idx1 <id>');
    });

    it('should replace every match of a RegExp without the global flag', () => {
      const rules = compileEventLogRules([{pattern: /\d+/, replacement: '<n>'}]);

      expect(normalizeEventText('took 12 ms at 345', rules)).toStrictEqual('took <n> ms at <n>');
    });

    it('should throw for a pattern that is neither a string nor a RegExp', () => {
      // @ts-expect-error -- an untyped config can pass any value as the pattern
      expect(() => compileEventLogRules([{pattern: 42, replacement: ''}])).toThrow('eventLog normalize pattern must be a string or a RegExp, got number');
    });

    it('should leave the RegExp of the caller unchanged', () => {
      const pattern = /\d+/i;
      compileEventLogRules([{pattern, replacement: ''}]);

      expect({flags: pattern.flags, lastIndex: pattern.lastIndex}).toStrictEqual({flags: 'i', lastIndex: 0});
    });

    it('should apply the rules in order', () => {
      const rules = compileEventLogRules([{pattern: /a/g, replacement: 'b'}, {pattern: 'b', replacement: 'c'}]);

      expect(normalizeEventText('ab', rules)).toStrictEqual('cc');
    });

    it('should collapse and trim whitespace', () => {
      expect(normalizeEventText('  first\n\tsecond   third ')).toStrictEqual('first second third');
    });

    it('should keep a text of exactly the cap', () => {
      const text = 'a'.repeat(maxEventTextLength);

      expect(normalizeEventText(text)).toStrictEqual(text);
    });

    it('should truncate a longer text with the marker inside the cap', () => {
      const text = normalizeEventText('a'.repeat(maxEventTextLength + 1));

      expect({length: text.length, end: text.slice(-4)}).toStrictEqual({length: maxEventTextLength, end: 'a...'});
    });

    it('should run the rules before truncating', () => {
      const rules = compileEventLogRules([{pattern: /x+/, replacement: 'x'}]);

      expect(normalizeEventText('x'.repeat(maxEventTextLength * 2), rules)).toStrictEqual('x');
    });

    it('should not split a surrogate pair at the cut', () => {
      const text = normalizeEventText(`${'a'.repeat(maxEventTextLength - 4)}😀${'b'.repeat(maxEventTextLength)}`);

      expect(text).toStrictEqual(`${'a'.repeat(maxEventTextLength - 4)}...`);
    });
  });

  describe('createEventLogEntry', () => {
    it('should join the console type and arguments', () => {
      expect(createEventLogEntry({kind: 'console', type: 'error', args: ['failed', '  twice']})).toStrictEqual({kind: 'console', text: 'error:failed twice'});
    });

    it('should take the first line of the exception description', () => {
      const entry = createEventLogEntry({kind: 'error', description: 'Error: boom\n    at run (app.js:1:1)', text: 'Uncaught'});

      expect(entry).toStrictEqual({kind: 'error', text: 'Error: boom'});
    });

    it.each([
      ['a missing', undefined],
      ['an empty', ''],
    ])('should fall back to the exception text for %s description', (_, description) => {
      expect(createEventLogEntry({kind: 'error', description, text: 'Uncaught boom'})).toStrictEqual({kind: 'error', text: 'Uncaught boom'});
    });

    it('should strip query and hash of a navigation', () => {
      expect(createEventLogEntry({kind: 'navigation', url: 'https://example.com/a?b=1#c'})).toStrictEqual({kind: 'navigation', text: 'https://example.com/a'});
    });

    it('should join method and stripped URL of a request', () => {
      expect(createEventLogEntry({kind: 'request', method: 'POST', url: 'https://example.com/api?t=1'})).toStrictEqual({kind: 'request', text: 'POST https://example.com/api'});
    });

    it('should apply the rules to every kind', () => {
      const rules = compileEventLogRules([{pattern: 'example', replacement: 'host'}]);

      expect(createEventLogEntry({kind: 'navigation', url: 'https://example.com/'}, rules)).toStrictEqual({kind: 'navigation', text: 'https://host.com/'});
    });
  });
});
