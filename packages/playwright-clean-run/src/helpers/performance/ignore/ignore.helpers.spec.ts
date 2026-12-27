import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  type CleanRunEntry,
} from '../clean-run-entry';
import {
  compileIgnoreRules,
} from '.';

const consoleError: CleanRunEntry = {kind: 'console-error', text: 'GET /missing took too long (1.5s)'};
const pageError: CleanRunEntry = {kind: 'page-error', text: 'TypeError: the total is undefined'};
const httpError: CleanRunEntry = {kind: 'http-error', text: 'GET /missing 404', url: '/missing'};
const requestFailed: CleanRunEntry = {kind: 'request-failed', text: 'POST https://ads.test/pixel net::ERR_FAILED', url: 'https://ads.test/pixel'};
const duplicateGet: CleanRunEntry = {kind: 'duplicate-get', text: 'GET /cart', url: '/cart'};
const entries = [consoleError, pageError, httpError, requestFailed, duplicateGet];

describe('compileIgnoreRules', () => {
  it('should ignore nothing by default', () => {
    expect(compileIgnoreRules(undefined)(entries)).toStrictEqual({kept: entries, ignoredCount: 0});
    expect(compileIgnoreRules({})(entries)).toStrictEqual({kept: entries, ignoredCount: 0});
    expect(compileIgnoreRules({url: [], message: []})(entries)).toStrictEqual({kept: entries, ignoredCount: 0});
  });

  it('should search a string literally', () => {
    const ignore = compileIgnoreRules({message: ['too long (1.5s)', 'the .* is']});

    expect(ignore([consoleError, pageError])).toStrictEqual({kept: [pageError], ignoredCount: 1});
  });

  it.each(['g', 'y', 'gy'])('should match every time with the flags "%s" and leave the pattern as it was', flags => {
    const pattern = new RegExp('TypeError', flags);
    pattern.lastIndex = 3;
    const ignore = compileIgnoreRules({message: [pattern]});

    expect(ignore([pageError, {...pageError, text: 'TypeError: b'}])).toStrictEqual({kept: [], ignoredCount: 2});
    expect(ignore([pageError])).toStrictEqual({kept: [], ignoredCount: 1});
    expect(pattern.lastIndex).toBe(3);
  });

  it('should search messages only in messages and URLs only in URLs', () => {
    expect(compileIgnoreRules({message: ['/missing']})(entries)).toStrictEqual({kept: [pageError, httpError, requestFailed, duplicateGet], ignoredCount: 1});
    expect(compileIgnoreRules({url: ['/missing', /^\/cart$/]})(entries)).toStrictEqual({kept: [consoleError, pageError, requestFailed], ignoredCount: 2});
    expect(compileIgnoreRules({url: ['GET', '404', 'net::']})(entries)).toStrictEqual({kept: entries, ignoredCount: 0});
  });

  it('should ignore an unexpected host by its URL, not by its text', () => {
    const unexpectedHost: CleanRunEntry = {kind: 'unexpected-host', text: 'https://ads.test', url: 'https://ads.test/'};

    expect(compileIgnoreRules({url: ['https://ads.test/']})([unexpectedHost])).toStrictEqual({kept: [], ignoredCount: 1});
    expect(compileIgnoreRules({message: ['ads.test']})([unexpectedHost])).toStrictEqual({kept: [unexpectedHost], ignoredCount: 0});
  });

  it('should count equal entries once', () => {
    const ignore = compileIgnoreRules({url: ['/cart']});

    expect(ignore([duplicateGet, httpError, {...duplicateGet}])).toStrictEqual({kept: [httpError], ignoredCount: 1});
  });

  it.each([
    '', /.*/, /.+/, /\S/, /[\s\S]/, /^/, /$/, /(?:)/, /.*/g, /.*/y,
  ])('should reject %o in both lists', pattern => {
    expect(() => compileIgnoreRules({url: [pattern]})).toThrow('in `ignore.url` of `cleanRun` matches every URL');
    expect(() => compileIgnoreRules({message: ['narrow', pattern]})).toThrow('in `ignore.message` of `cleanRun` matches every message');
  });

  it('should reject what only matches every URL in the list of URLs alone', () => {
    expect(() => compileIgnoreRules({url: ['/']})).toThrow('The pattern \'/\' in `ignore.url` of `cleanRun` matches every URL');
    expect(() => compileIgnoreRules({url: [/^\/|^https:/]})).toThrow('The pattern /^\\/|^https:/ in `ignore.url`');
    expect(compileIgnoreRules({message: ['/']})([consoleError])).toStrictEqual({kept: [], ignoredCount: 1});
  });

  it('should accept narrow patterns', () => {
    expect(() => compileIgnoreRules({
      url: ['/api/', /^https:/, /\.js$/, ':id'], message: ['TypeError', /^Uncaught/, 'boom', /\d/],
    })).not.toThrow();
  });

  it('should reject patterns of another type and a list that is none', () => {
    // @ts-expect-error -- a pattern is a string or a RegExp
    expect(() => compileIgnoreRules({url: [42]})).toThrow('The pattern 42 in `ignore.url` of `cleanRun` is neither a string nor a RegExp');
    // @ts-expect-error -- a pattern is a string or a RegExp
    expect(() => compileIgnoreRules({message: [undefined]})).toThrow('The pattern undefined in `ignore.message`');
    // @ts-expect-error -- a list is an array
    expect(() => compileIgnoreRules({message: 'boom'})).toThrow('`ignore.message` of `cleanRun` has to be an array of strings and RegExps');
  });
});
