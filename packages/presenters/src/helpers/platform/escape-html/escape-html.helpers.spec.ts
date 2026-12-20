import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  escapeHtml,
  toScriptJson,
} from '.';

describe('escapeHtml', () => {
  it('should escape the characters of html content and attributes', () => {
    expect(escapeHtml('<a href="x">Tom & Jerry\'s</a>')).toBe('&lt;a href=&quot;x&quot;&gt;Tom &amp; Jerry&#039;s&lt;/a&gt;');
  });

  it('should escape an ampersand only once', () => {
    expect(escapeHtml('&lt;')).toBe('&amp;lt;');
  });

  it('should serialize JSON for an inline script without a closing script tag', () => {
    expect(toScriptJson({name: '</script><script>alert(1)</script>'})).toBe(String.raw`{"name":"\u003c/script>\u003cscript>alert(1)\u003c/script>"}`);
  });
});
