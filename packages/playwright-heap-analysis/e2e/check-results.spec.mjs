import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  afterEach,
  beforeEach,
  describe,
  it,
} from 'node:test';
import {
  checkResults,
} from './check-results.mjs';

const token = 'tokenOfThePage';
const leakMessage = 'Error: leak retains objects:\nRetainedRecord: 11 retained, +10 over 10 repetitions (+1 per repetition)';
const cleanCase = {title: 'clean', projects: ['chromium'], files: ['clean-after.heapsnapshot', 'clean-before.heapsnapshot', 'clean-manifest.json']};
const leakCase = {
  title: 'leak',
  projects: ['chromium'],
  files: ['leak-after.heapsnapshot', 'leak-before.heapsnapshot', 'leak-manifest.json'],
  reasons: [/^RetainedRecord: \d+ retained, \+10 /m],
};

const reportOf = (...specs) => ({errors: [], suites: [{title: 'heap.spec.ts', specs}]});
const failuresOf = (report, cases, options = {}) => checkResults(report, {
  cases, repeatEach: 1, output: '', ...options,
}).failures;

describe('checkResults', () => {
  let directory;

  beforeEach(() => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'heap-results-'));
  });

  afterEach(() => {
    fs.rmSync(directory, {recursive: true, force: true});
  });

  /**
   * A run of a test as Playwright's JSON reporter lists it, with the files the check leaves in its output folder
   */
  function specOf({title, files}, {status = 'passed', messages = [], projectName = 'chromium', mode = 0o600, contents = {}} = {}) {
    const outputDir = fs.mkdtempSync(path.join(directory, `${title}-`));
    for (const file of files) {
      const content = file.endsWith('.json') ? JSON.stringify({name: title, repetitions: 10, browserVersion: 'HeadlessChrome/145.0.0.0'}) : '{}';
      fs.writeFileSync(path.join(outputDir, file), contents[file] ?? content, {mode});
    }

    return {
      title,
      tests: [{
        projectName,
        annotations: [{type: 'outputDir', description: outputDir}],
        results: [{status, errors: messages.map(message => ({message}))}],
      }],
    };
  }

  it('counts the runs that ended as expected', () => {
    const report = reportOf(specOf(cleanCase), specOf(cleanCase), specOf(leakCase, {status: 'failed', messages: [leakMessage]}), specOf(leakCase, {status: 'failed', messages: [leakMessage]}));

    assert.deepEqual(checkResults(report, {cases: [cleanCase, leakCase], repeatEach: 2, output: ''}), {
      failures: [],
      counts: ['clean [chromium]: 2/2 passed', 'leak [chromium]: 2/2 failed for the stated reason'],
    });
  });

  it('finds the tests of a nested suite', () => {
    const report = {errors: [], suites: [{title: 'heap.spec.ts', specs: [], suites: [{title: 'group', specs: [specOf(cleanCase)]}]}]};

    assert.deepEqual(failuresOf(report, [cleanCase]), []);
  });

  it('reports a leak that is not found', () => {
    assert.deepEqual(failuresOf(reportOf(specOf(leakCase)), [leakCase]), ['leak [chromium]: passed, but has to end as failed']);
  });

  it('reports a clean page that fails, with its message', () => {
    const report = reportOf(specOf(cleanCase, {status: 'failed', messages: ['Error: Object: 12 retained']}));

    assert.deepEqual(failuresOf(report, [cleanCase]), ['clean [chromium]: failed, but has to end as passed: Error: Object: 12 retained']);
  });

  it('reports a test that fails for another reason', () => {
    const report = reportOf(specOf(leakCase, {status: 'failed', messages: ['Error: page closed']}));

    assert.deepEqual(failuresOf(report, [leakCase]), [String.raw`leak [chromium]: the message does not match /^RetainedRecord: \d+ retained, \+10 /m: Error: page closed`]);
  });

  it('reports missing and additional runs per project', () => {
    const inBoth = {...cleanCase, projects: ['chromium', 'trace']};
    const report = reportOf(specOf(cleanCase), specOf(cleanCase));

    assert.deepEqual(failuresOf(report, [inBoth]), ['clean [chromium]: 2 result(s) instead of 1', 'clean [trace]: 0 result(s) instead of 1']);
  });

  it('counts a retried test as an additional result', () => {
    const spec = specOf(cleanCase);
    spec.tests[0].results.unshift({status: 'failed', errors: []});

    assert.ok(failuresOf(reportOf(spec), [cleanCase]).includes('clean [chromium]: 2 result(s) instead of 1'));
  });

  it('reports a test or a project that no case expects', () => {
    const report = reportOf(specOf(cleanCase), specOf(leakCase), specOf(cleanCase, {projectName: 'trace'}));

    assert.deepEqual(failuresOf(report, [cleanCase]), ['leak [chromium]: not expected by any case', 'clean [trace]: not expected by any case']);
  });

  it('reports the errors outside of the tests', () => {
    const report = {...reportOf(specOf(cleanCase)), errors: [{message: 'Error: Cannot find package'}]};

    assert.deepEqual(failuresOf(report, [cleanCase]), ['Playwright reported an error outside of the tests: Error: Cannot find package']);
  });

  it('reports missing and additional files', () => {
    const spec = specOf({...cleanCase, files: ['clean-before.heapsnapshot']});

    assert.deepEqual(failuresOf(reportOf(spec), [cleanCase]), [
      'clean [chromium]: wrote clean-before.heapsnapshot instead of clean-after.heapsnapshot, clean-before.heapsnapshot, clean-manifest.json',
    ]);
  });

  it('reports files that others can read', () => {
    const failures = failuresOf(reportOf(specOf(cleanCase, {mode: 0o644})), [cleanCase]);

    assert.deepEqual(failures, cleanCase.files.map(file => `clean [chromium]: ${file} has the mode 644 instead of 600`));
  });

  it('reports a manifest with other fields', () => {
    const contents = {'clean-manifest.json': '{"name":"clean","url":"http://heap.test"}'};

    assert.deepEqual(failuresOf(reportOf(specOf(cleanCase, {contents})), [cleanCase]), [
      'clean [chromium]: clean-manifest.json holds name, url instead of name, repetitions, browserVersion',
    ]);
  });

  it('accepts secrets that only the snapshots hold', () => {
    const secretCase = {...leakCase, secrets: [token]};
    const contents = {'leak-after.heapsnapshot': `<div data-token="${token}">`};

    assert.deepEqual(failuresOf(reportOf(specOf(secretCase, {status: 'failed', messages: [leakMessage], contents})), [secretCase]), []);
  });

  it('reports secrets in the output, the errors and the manifest, without printing them', () => {
    const secretCase = {...leakCase, secrets: [token]};
    const contents = {
      'leak-after.heapsnapshot': token,
      'leak-manifest.json': JSON.stringify({name: token, repetitions: 10, browserVersion: ''}),
    };
    const report = reportOf(specOf(secretCase, {status: 'failed', messages: [`${leakMessage}\n${token}`], contents}));

    assert.deepEqual(failuresOf(report, [secretCase], {output: `1) leak ${token}`}), [
      'leak [chromium]: leak-manifest.json holds secret 1',
      'leak: the output of Playwright holds secret 1',
      'leak: the JSON report holds secret 1',
    ]);
  });

  it('reports a secret that never was in the page, as its absence would prove nothing', () => {
    const secretCase = {...leakCase, secrets: [token]};
    const report = reportOf(specOf(secretCase, {status: 'failed', messages: [leakMessage]}));

    assert.deepEqual(failuresOf(report, [secretCase]), ['leak [chromium]: no snapshot holds secret 1, so its absence elsewhere proves nothing']);
  });
});
