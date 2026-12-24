import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  escapeXml,
  escapeXmlAttribute,
} from '.';

describe('escapeXml', () => {
  it('should escape the five markup characters of xml', () => {
    expect(escapeXml('<a b="x">Tom & Jerry\'s</a>')).toBe('&lt;a b=&quot;x&quot;&gt;Tom &amp; Jerry&apos;s&lt;/a&gt;');
  });

  it('should escape an ampersand only once', () => {
    expect(escapeXml('&lt;')).toBe('&amp;lt;');
  });

  it('should remove the control characters, NUL and lone surrogates that xml 1.0 forbids', () => {
    expect(escapeXml('a\u0000b\u0001c\u001Fd\uD800e\uDFFFf\uFFFEg\uFFFFh')).toBe('abcdefgh');
  });

  it('should keep tabs, newlines, carriage returns and emoji', () => {
    expect(escapeXml('a\tb\nc\rd 🚀 é')).toBe('a\tb\nc\rd 🚀 é');
  });

  it('should encode newlines, carriage returns and tabs in attributes so parsers keep them', () => {
    expect(escapeXmlAttribute('a\tb\nc\rd "e" & <f>\u0000')).toBe('a&#9;b&#10;c&#13;d &quot;e&quot; &amp; &lt;f&gt;');
  });
});
