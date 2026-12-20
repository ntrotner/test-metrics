import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  escapeHtml,
} from '.';

describe('escapeHtml', () => {
  it('should escape the characters of html content and attributes', () => {
    expect(escapeHtml('<a href="x">Tom & Jerry\'s</a>')).toBe('&lt;a href=&quot;x&quot;&gt;Tom &amp; Jerry&#039;s&lt;/a&gt;');
  });

  it('should escape an ampersand only once', () => {
    expect(escapeHtml('&lt;')).toBe('&amp;lt;');
  });
});
