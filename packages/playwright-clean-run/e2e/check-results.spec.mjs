import assert from 'node:assert/strict';
import {
  describe,
  it,
} from 'node:test';
import {
  checkResults,
} from './check-results.mjs';

const cases = [{title: 'clean'}, {title: 'broken', status: 'failed', message: ['Error: new entries (1):', '  page-error  a']}];
const resultOf = (title, status, messages = [], {projectName = 'chromium', annotations = []} = {}) => ({
  title, tests: [{projectName, annotations, results: [{status, errors: messages.map(message => ({message}))}]}],
});
const clean = resultOf('clean', 'passed');
const broken = resultOf('broken', 'failed', ['Error: new entries (1):\n  page-error  a\nTo accept them']);
const observedResult = description => resultOf('clean', 'passed', [], {annotations: [{type: 'clean-run-observed', description}]});
const judge = (specs, options = {}) => checkResults({errors: [], suites: [{title: 'clean-run.spec.ts', specs}], ...options.report}, {
  cases, secrets: ['seededToken'], repeatEach: 1, output: '', ...options,
});

describe('checkResults', () => {
  it('should accept tests that end as expected', () => {
    assert.deepEqual(judge([clean, broken]), {failures: [], counts: ['clean [chromium]: 1/1 passed as expected', 'broken [chromium]: 1/1 failed as expected']});
  });

  it('should fail on another status', () => {
    assert.deepEqual(judge([resultOf('clean', 'skipped'), broken]).failures, ['clean [chromium]: skipped, but has to end as passed']);
  });

  it('should fail on another reason, one entry too many and an error of a passed test', () => {
    assert.equal(judge([clean, resultOf('broken', 'failed', ['Error: timeout'])]).failures.length, 1);
    assert.equal(judge([clean, resultOf('broken', 'failed', ['Error: new entries (1):\n  page-error  ab'])]).failures.length, 1);
    assert.equal(judge([resultOf('clean', 'passed', ['Error']), broken]).failures.length, 1);
  });

  it('should fail on a missing, a repeated and an unknown test', () => {
    assert.deepEqual(judge([broken]).failures, ['clean [chromium]: 0 result(s) instead of 1']);
    assert.deepEqual(judge([clean, clean, broken]).failures, ['clean [chromium]: 2 result(s) instead of 1']);
    assert.deepEqual(judge([clean, broken, resultOf('clean', 'passed', [], {projectName: 'off'})]).failures, ['clean [off]: not expected by any case']);
  });

  it('should expect a test of several spec files once per file', () => {
    const inTwoFiles = {cases: [{title: 'clean', specFiles: 2}]};
    assert.deepEqual(judge([clean, clean], inTwoFiles), {failures: [], counts: ['clean [chromium]: 2/2 passed as expected']});
    assert.deepEqual(judge([clean], inTwoFiles).failures, ['clean [chromium]: 1 result(s) instead of 2']);
  });

  it('should expect ignored entries in the annotation and in the output of every run', () => {
    const ignoring = {cases: [{title: 'clean', ignored: 3}], output: '[PerformanceLogger] [now] [info] 3 entries ignored \n  ok 1 clean\n'};
    const reported = resultOf('clean', 'passed', [], {annotations: [{type: 'clean-run-ignored', description: '3 entries ignored'}]});
    assert.deepEqual(judge([reported], ignoring).failures, []);
    assert.deepEqual(judge([clean], ignoring).failures, ['clean [chromium]: the ignored entries are not ["3 entries ignored"], but []']);
    assert.deepEqual(judge([reported], {...ignoring, output: ''}).failures, ['printed [] instead of ["3 entries ignored"]']);
    assert.equal(judge([reported], {...ignoring, cases: [{title: 'clean'}]}).failures.length, 2);
  });

  it('should expect observed entries in the annotation and their header in the output of every run', () => {
    const observing = {
      cases: [{title: 'clean', observed: ['page-error  a', 'page-error  b']}],
      output: '[PerformanceLogger] [now] [warning] New entries observed (2), not failing the test:\n  page-error  a\n  page-error  b \n  ok 1 clean\n',
    };
    const reported = observedResult('New entries observed (2), not failing the test:\n  page-error  a\n  page-error  b');
    assert.deepEqual(judge([reported], observing).failures, []);
    assert.deepEqual(judge([clean], observing).failures, [
      String.raw`clean [chromium]: the observed entries are not ["New entries observed (2), not failing the test:\n  page-error  a\n  page-error  b"], but []`,
    ]);
    assert.equal(judge([observedResult('New entries observed (1), not failing the test:\n  page-error  a')], observing).failures.length, 1);
    assert.deepEqual(judge([reported], {...observing, output: ''}).failures, ['printed [] instead of ["New entries observed (2), not failing the test:"]']);
    assert.equal(judge([reported], {...observing, output: observing.output.repeat(2)}).failures.length, 1);
    assert.equal(judge([reported], {...observing, cases: [{title: 'clean'}]}).failures.length, 2);
  });

  it('should fail on an error outside of the tests', () => {
    assert.deepEqual(judge([clean, broken], {report: {errors: [{message: 'no config'}]}}).failures, ['Playwright reported an error outside of the tests: no config']);
  });

  it('should fail without a secret to look for', () => {
    assert.deepEqual(judge([clean, broken], {secrets: []}).failures, ['no secret to look for, so nothing shows that they are masked']);
  });

  it('should fail on a secret without printing it', () => {
    const {failures} = judge([clean, broken], {output: 'got seededToken', report: {errors: [], stats: 'seededToken'}});
    assert.deepEqual(failures, ['the output of Playwright holds secret 1', 'the JSON report holds secret 1']);
  });
});
