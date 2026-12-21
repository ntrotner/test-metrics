import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  csvNumber,
  csvRow,
} from '.';

describe('csv-cell', () => {
  it('should keep plain text, empty text and unicode unquoted', () => {
    expect(csvRow(['checkout', '', 'Größe 🚀'])).toBe('checkout,,Größe 🚀\r\n');
  });

  it('should quote a cell holding a comma, quote, carriage return or line feed and double its quotes', () => {
    expect(csvRow(['a,b', 'say "hi"', 'a\rb', 'a\nb', 'a\r\nb'])).toBe('"a,b","say ""hi""","a\rb","a\nb","a\r\nb"\r\n');
  });

  it('should not quote a cell for a semicolon, tab or leading space', () => {
    expect(csvRow(['a;b', 'a\tb', ' a'])).toBe('a;b,a\tb, a\r\n');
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
