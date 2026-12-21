import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  csvCell,
  csvNumber,
  csvRow,
} from '.';

describe('csv-cell', () => {
  it('should keep plain text, empty text and unicode unquoted', () => {
    expect(['checkout', '', 'Größe 🚀'].map(text => csvCell(text))).toStrictEqual(['checkout', '', 'Größe 🚀']);
  });

  it('should quote a cell holding a comma, quote, carriage return or line feed and double its quotes', () => {
    expect(['a,b', 'say "hi"', 'a\rb', 'a\nb', 'a\r\nb'].map(text => csvCell(text))).toStrictEqual(['"a,b"', '"say ""hi"""', '"a\rb"', '"a\nb"', '"a\r\nb"']);
  });

  it('should not quote a cell for a semicolon, tab or leading space', () => {
    expect(['a;b', 'a\tb', ' a'].map(text => csvCell(text))).toStrictEqual(['a;b', 'a\tb', ' a']);
  });

  it('should write numbers locale independently with a dot and without grouping', () => {
    expect([1234.5, 0.001, 42, -7.25].map(value => csvNumber(value))).toStrictEqual(['1234.5', '0.001', '42', '-7.25']);
  });

  it('should write large numbers in exponent notation and negative zero as zero', () => {
    expect([1e21, -0].map(value => csvNumber(value))).toStrictEqual(['1e+21', '0']);
  });

  it('should leave the cell empty for undefined, NaN and infinite values', () => {
    expect([undefined, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY].map(value => csvNumber(value))).toStrictEqual(['', '', '', '']);
  });

  it('should join the cells of a row with commas, quote those that need it and end the row with CRLF', () => {
    expect(csvRow(['checkout, guest', '', 'JSHeapUsedSize', csvNumber(1234.5), 'bytes'])).toBe('"checkout, guest",,JSHeapUsedSize,1234.5,bytes\r\n');
  });
});
