import assert from 'node:assert/strict';
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import {
  tmpdir,
} from 'node:os';
import path from 'node:path';
import {
  afterEach,
  beforeEach,
  describe,
  it,
} from 'node:test';
import {
  bundleFailures,
  judgeReport,
  parseArguments,
} from './packed-e2e.mjs';

let scratchDir;

beforeEach(() => {
  scratchDir = mkdtempSync(path.join(tmpdir(), 'packed-e2e-'));
});

afterEach(() => {
  rmSync(scratchDir, {recursive: true, force: true});
});

/**
 * @param {Record<string, string>} files content of each file of the installed package, by its path in `lib/`
 */
function install(files) {
  for (const [file, content] of Object.entries(files)) {
    const target = path.join(scratchDir, 'node_modules', 'some-package', 'lib', file);
    mkdirSync(path.dirname(target), {recursive: true});
    writeFileSync(target, content);
  }
}

/**
 * @param {import('./packed-e2e.mjs').Judge} judge judge of the suite
 * @param {{output?: string, repeatEach?: number}} options what Playwright printed and how often each test runs
 */
const verdictOf = (judge, {output = '', repeatEach = 1} = {}) => judgeReport({
  scratchDir, output, repeatEach, judge,
});

/**
 * @param {object[]} specs tests of the report, in a nested suite
 */
function writeReport(specs) {
  const report = {errors: [], suites: [{title: 'some.spec.ts', suites: [{title: 'group', specs}]}]};
  writeFileSync(path.join(scratchDir, 'results.json'), JSON.stringify(report));
  return report;
}

describe('bundleFailures', () => {
  it('accepts a package that only imports what a user can install', () => {
    install({'index.js': 'import {test} from "@playwright/test";', 'index.d.ts': 'export {test} from \'@playwright/test\';'});

    assert.deepEqual(bundleFailures(scratchDir, 'some-package'), []);
  });

  it('reports a private import in the code and in the declarations, also in a folder', () => {
    install({
      'index.js': 'import {mask} from "@test-metrics/core";',
      'chunks/types.d.ts': 'export type {Entry} from \'@test-metrics/core/types\';',
      'clean.js': 'export {};',
    });

    assert.deepEqual(bundleFailures(scratchDir, 'some-package').toSorted(), [
      'lib/chunks/types.d.ts of the installed package imports a private package',
      'lib/index.js of the installed package imports a private package',
    ]);
  });
});

describe('judgeReport', () => {
  const run = {title: 'clean', tests: [{projectName: 'chromium', annotations: [], results: [{status: 'passed', errors: []}]}]};

  it('fails on a missing report, without asking the judge', () => {
    assert.deepEqual(verdictOf(() => assert.fail('nothing to judge')), {failures: ['Playwright wrote no report'], counts: []});
  });

  it('fails on a report without a test result, although the judge finds nothing', () => {
    writeReport([{title: 'clean', tests: [{projectName: 'chromium', annotations: [], results: []}]}]);

    assert.deepEqual(verdictOf(() => ({failures: [], counts: []})).failures, ['Playwright reported no test result']);
  });

  it('keeps what the judge finds in a report without a test result', () => {
    writeReport([]);

    assert.deepEqual(verdictOf(() => ({failures: ['cannot find package'], counts: ['clean: 0/1']})), {
      failures: ['Playwright reported no test result', 'cannot find package'],
      counts: ['clean: 0/1'],
    });
  });

  it('hands the run to the judge and returns its verdict', () => {
    const report = writeReport([run]);
    const received = [];
    const verdict = {failures: ['wrong'], counts: ['clean: 0/2']};
    const judge = judged => {
      received.push(judged);
      return verdict;
    };

    assert.deepEqual(verdictOf(judge, {output: 'printed', repeatEach: 2}), verdict);
    assert.deepEqual(received, [{
      report, output: 'printed', repeatEach: 2, scratchDir,
    }]);
  });
});

describe('parseArguments', () => {
  it('runs each test once against the installed version by default', () => {
    assert.deepEqual(parseArguments([], '1.58.2'), {playwrightVersion: '1.58.2', withDeps: false, repeatEach: 1});
  });

  it('reads every flag', () => {
    const args = ['--playwright-version=latest', '--with-deps', '--repeat-each=20'];

    assert.deepEqual(parseArguments(args, '1.58.2'), {playwrightVersion: 'latest', withDeps: true, repeatEach: 20});
  });

  for (const [argument, message] of [
    ['--playwright-version=', /--playwright-version needs a value/],
    ['--repeat-each=0', /--repeat-each needs a positive integer, got 0/],
    ['--repeat-each=2x', /--repeat-each needs a positive integer, got 2x/],
    ['--retries=1', /Unknown option '--retries'/],
    ['heap.spec.ts', /Unexpected argument 'heap\.spec\.ts'/],
  ]) {
    it(`rejects ${argument}`, () => {
      assert.throws(() => parseArguments([argument], '1.58.2'), message);
    });
  }
});
