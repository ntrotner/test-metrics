import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';
import {
  baselinePath,
  isUpdateRequested,
  readBaseline,
  writeBaseline,
} from '.';

const rootDir = path.resolve('/shop');
const pathOf = (titlePath: string[], projectName = 'chromium') => baselinePath({rootDir, titlePath, projectName});

describe('Baseline helpers', () => {
  describe('baselinePath', () => {
    it('should name the file after the test, a hash of its titles and project, and the project, next to the spec file', () => {
      expect(pathOf(['e2e/cart.spec.ts', 'Cart', 'adds an item'])).toBe(path.join(rootDir, 'e2e', 'cart.spec.ts-clean-run', 'adds-an-item-f2da04d9362e-chromium.json'));
    });

    it('should resolve a spec file outside of the root folder', () => {
      expect(pathOf(['../cart.spec.ts', 'Cart', 'adds an item'])).toBe(path.resolve('/cart.spec.ts-clean-run/adds-an-item-f2da04d9362e-chromium.json'));
    });

    it('should keep tests apart that only differ in group, spec file, project, nesting or replaced characters', () => {
      const paths = [
        pathOf(['a.spec.ts', 'Cart', 'opens']),
        pathOf(['a.spec.ts', 'Shop', 'opens']),
        pathOf(['a.spec.ts', 'opens']),
        pathOf(['b.spec.ts', 'opens']),
        pathOf(['a.spec.ts', 'opens'], 'mobile'),
        pathOf(['a.spec.ts', 'a/b']),
        pathOf(['a.spec.ts', 'a b']),
        pathOf(['a.spec.ts', 'a', 'b']),
      ];

      expect(new Set(paths).size).toBe(paths.length);
    });

    it.each([
      {title: '  a/b: "c"?  ', projectName: 'Mobile Chrome', name: /^a-b-c-[\da-f]{12}-Mobile-Chrome\.json$/},
      {title: '../../etc', projectName: '..', name: /^etc-[\da-f]{12}\.json$/},
      {title: 'カート', projectName: '', name: /^[\da-f]{12}\.json$/},
      {title: 'a'.repeat(61), projectName: 'b'.repeat(31), name: /^a{60}-[\da-f]{12}-b{30}\.json$/},
    ])('should make $title in project "$projectName" a file name', ({title, projectName, name}) => {
      expect(path.basename(pathOf(['a.spec.ts', title], projectName))).toMatch(name);
    });
  });

  describe('isUpdateRequested', () => {
    const environmentOf = (update: string | undefined, ci: string | undefined) => Object.fromEntries([['UPDATE_CLEAN_RUN_BASELINE', update], ['CI', ci]]);

    it.each([undefined, '', '0', 'true', 'all'])('should not update with UPDATE_CLEAN_RUN_BASELINE=%s, also in CI', value => {
      expect(isUpdateRequested(environmentOf(value, '1'))).toBe(false);
    });

    it.each([undefined, ''])('should update with UPDATE_CLEAN_RUN_BASELINE=1 and CI=%s', ci => {
      expect(isUpdateRequested(environmentOf('1', ci))).toBe(true);
    });

    it.each(['1', 'true', 'false'])('should refuse to update with CI=%s', ci => {
      expect(() => isUpdateRequested(environmentOf('1', ci))).toThrow('UPDATE_CLEAN_RUN_BASELINE=1 is refused, as CI is set. Accept entries locally and commit the baseline; CI only compares.');
    });
  });

  describe('baseline files', () => {
    let directory: string;
    let file: string;

    beforeEach(() => {
      directory = fs.mkdtempSync(path.join(os.tmpdir(), 'clean-run-baseline-'));
      file = path.join(directory, 'cart.spec.ts-clean-run', 'opens.json');
    });

    afterEach(() => {
      fs.rmSync(directory, {recursive: true, force: true});
    });

    const seed = (content: string) => {
      fs.mkdirSync(path.dirname(file));
      fs.writeFileSync(file, content);
    };

    it('should take a missing file for an empty baseline', () => {
      expect(readBaseline(file)).toStrictEqual([]);
    });

    it('should write sorted and distinct entries without their URL, replacing the file', () => {
      seed('not json');
      writeBaseline(file, [
        {kind: 'page-error', text: 'Error: a'},
        {kind: 'http-error', text: 'GET /missing 404', url: '/missing'},
        {kind: 'page-error', text: 'Error: a'},
      ]);

      expect(fs.readFileSync(file, 'utf8')).toBe(`{
  "version": 1,
  "entries": [
    {
      "kind": "http-error",
      "text": "GET /missing 404"
    },
    {
      "kind": "page-error",
      "text": "Error: a"
    }
  ]
}
`);
    });

    it('should create the folder and read back what it wrote', () => {
      const entries = [{kind: 'duplicate-get', text: 'GET /items'}, {kind: 'request-failed', text: 'GET /api net::ERR_FAILED'}] as const;
      writeBaseline(file, entries);

      expect(readBaseline(file)).toStrictEqual(entries);
    });

    it('should read back a console warning, which it writes without a URL', () => {
      writeBaseline(file, [{kind: 'console-warning', text: 'careful', url: '/cart'}]);

      expect(fs.readFileSync(file, 'utf8')).not.toContain('url');
      expect(readBaseline(file)).toStrictEqual([{kind: 'console-warning', text: 'careful'}]);
    });

    it('should read back entries of custom kinds, sorted among the built-in ones and without their URL', () => {
      writeBaseline(file, [{kind: 'shop:price', text: '/cart 0.00', url: '/cart'}, {kind: 'page-error', text: 'Error: a'}, {kind: 'a11y:label', text: 'No label'}]);

      expect(fs.readFileSync(file, 'utf8')).toContain('"version": 1');
      expect(readBaseline(file)).toStrictEqual([{kind: 'a11y:label', text: 'No label'}, {kind: 'page-error', text: 'Error: a'}, {kind: 'shop:price', text: '/cart 0.00'}]);
    });

    it('should accept entries in any order and more than once, as a merge may leave them', () => {
      seed('{"version":1,"entries":[{"kind":"page-error","text":"b"},{"kind":"console-error","text":"a"},{"kind":"page-error","text":"b"}]}');

      expect(readBaseline(file)).toStrictEqual([{kind: 'page-error', text: 'b'}, {kind: 'console-error', text: 'a'}, {kind: 'page-error', text: 'b'}]);
    });

    it('should delete the file without entries, whatever it holds, and keep the folder', () => {
      seed('not json');
      writeBaseline(file, []);

      expect(fs.readdirSync(path.dirname(file))).toStrictEqual([]);
    });

    it('should create nothing without entries', () => {
      writeBaseline(file, []);

      expect(fs.readdirSync(directory)).toStrictEqual([]);
    });

    it.each([
      {content: '', reason: 'it is not valid JSON'},
      {content: 'secretToken', reason: 'it is not valid JSON'},
      {content: '<<<<<<< secretToken\n{"version":1,"entries":[]}', reason: 'it is not valid JSON'},
      {content: 'null', reason: 'its version is not 1'},
      {content: '["secretToken"]', reason: 'its version is not 1'},
      {content: '{"entries":[]}', reason: 'its version is not 1'},
      {content: '{"version":"secretToken","entries":[]}', reason: 'its version is not 1'},
      {content: '{"version":2,"entries":[]}', reason: 'its version is not 1'},
      {content: '{"version":1}', reason: 'its entries are not a list'},
      {content: '{"version":1,"entries":{"secretToken":1}}', reason: 'its entries are not a list'},
      {content: '{"version":1,"entries":[{"kind":"page-error","text":"a"},"secretToken"]}', reason: 'entry 2 has no known kind or no text'},
      {content: '{"version":1,"entries":[null]}', reason: 'entry 1 has no known kind or no text'},
      {content: '{"version":1,"entries":[{"kind":"secretToken","text":"a"}]}', reason: 'entry 1 has no known kind or no text'},
      {content: '{"version":1,"entries":[{"kind":"secretToken:a","text":"a"}]}', reason: 'entry 1 has no known kind or no text'},
      {content: '{"version":1,"entries":[{"kind":"page-error","text":["secretToken"]}]}', reason: 'entry 1 has no known kind or no text'},
      {content: '{"version":1,"entries":[{"kind":"page-error"}]}', reason: 'entry 1 has no known kind or no text'},
    ])('should name the file and the reason, but nothing of the content $content', ({content, reason}) => {
      seed(content);

      expect(() => readBaseline(file)).toThrow(new Error(`playwright-clean-run could not read the baseline ${file}: ${reason}`));
    });

    it('should only take a file that does not exist for a missing one', () => {
      fs.mkdirSync(file, {recursive: true});

      expect(() => readBaseline(file)).toThrow(new Error(`playwright-clean-run could not read the baseline ${file}: EISDIR`));
    });
  });
});
