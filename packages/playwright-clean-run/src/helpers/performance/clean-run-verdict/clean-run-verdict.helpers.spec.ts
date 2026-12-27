import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  describeFailure,
  describeObserved,
  judgeRun,
  parseObserve,
} from '.';

const pageError = {kind: 'page-error', text: 'Error: a'} as const;
const consoleError = {kind: 'console-error', text: 'b'} as const;
const run = {
  status: 'passed', expectedStatus: 'passed', browserName: 'chromium', pages: 1, requests: 1, entries: [pageError, consoleError, pageError], baseline: [],
} as const;

describe('judgeRun', () => {
  it('should find the distinct entries that are not in the baseline', () => {
    expect(judgeRun(run)).toStrictEqual({outcome: 'new-entries', entries: [consoleError, pageError]});
    expect(judgeRun({...run, baseline: [consoleError]})).toStrictEqual({outcome: 'new-entries', entries: [pageError]});
  });

  it('should not take an entry of another kind for the one of the baseline', () => {
    expect(judgeRun({...run, entries: [pageError], baseline: [{kind: 'console-error', text: pageError.text}]})).toStrictEqual({outcome: 'new-entries', entries: [pageError]});
  });

  it('should find a run clean without entries or with all of them in the baseline', () => {
    expect(judgeRun({...run, entries: []})).toStrictEqual({outcome: 'clean'});
    expect(judgeRun({...run, baseline: [consoleError, pageError]})).toStrictEqual({outcome: 'clean'});
  });

  it.each([
    {status: 'failed', expectedStatus: 'passed'},
    {status: 'timedOut', expectedStatus: 'passed'},
    {status: 'skipped', expectedStatus: 'skipped'},
    {status: 'failed', expectedStatus: 'failed'},
    {status: 'passed', expectedStatus: 'failed'},
    {status: undefined, expectedStatus: 'passed'},
  ] as const)('should not judge a test that is $status and has to be $expectedStatus, whatever else is wrong', statuses => {
    expect(judgeRun({
      ...run, ...statuses, browserName: 'firefox', pages: 0, requests: 0,
    })).toStrictEqual({outcome: 'not-judged'});
  });

  it('should name an unsupported browser before anything it may not have observed', () => {
    expect(judgeRun({...run, browserName: 'firefox', pages: 0})).toStrictEqual({outcome: 'unsupported-browser', browserName: 'firefox'});
  });

  it.each([{pages: 0, requests: 1}, {pages: 1, requests: 0}])('should find nothing observed with $pages page(s) and $requests request(s)', counts => {
    expect(judgeRun({...run, ...counts})).toStrictEqual({outcome: 'nothing-observed', ...counts});
  });
});

describe('describeFailure', () => {
  it('should list the new entries and say how to accept them', () => {
    expect(describeFailure({outcome: 'new-entries', entries: [consoleError, pageError]})).toBe([
      'The test passed, but its page produced new entries (2):',
      '  console-error  b',
      '  page-error  Error: a',
      'To accept them, run this test locally with UPDATE_CLEAN_RUN_BASELINE=1 and review the baseline diff.',
    ].join('\n'));
  });

  it('should name the browser and the way out', () => {
    expect(describeFailure({outcome: 'unsupported-browser', browserName: 'webkit'})).toBe('playwright-clean-run supports Chromium only, not webkit. Set `cleanRun: false` for this project or test.');
  });

  it('should say what was not observed', () => {
    expect(describeFailure({outcome: 'nothing-observed', pages: 1, requests: 0})).toBe([
      'playwright-clean-run observed 1 page(s) and 0 request(s) in the context of this test.',
      'It cannot tell whether the run was clean. Set `cleanRun: false` for a test that loads no page.',
    ].join('\n'));
  });

  it.each([{outcome: 'clean'}, {outcome: 'not-judged'}] as const)('should have nothing to say about a run that is $outcome', verdict => {
    expect(describeFailure(verdict)).toBeUndefined();
  });
});

describe('describeObserved', () => {
  it('should list the new entries without a way to accept them', () => {
    expect(describeObserved([consoleError, pageError])).toBe([
      'New entries observed (2), not failing the test:',
      '  console-error  b',
      '  page-error  Error: a',
    ].join('\n'));
  });
});

describe('parseObserve', () => {
  it('should be off unless it is set to true', () => {
    expect([parseObserve(), parseObserve(undefined), parseObserve(false), parseObserve(true)]).toStrictEqual([false, false, false, true]);
  });

  it.each([
    {value: 'true', printed: '\'true\''},
    {value: 1, printed: '1'},
    {value: null, printed: 'null'},
    {value: {}, printed: '{}'},
  ])('should reject $printed', ({value, printed}) => {
    expect(() => parseObserve(value)).toThrow(new TypeError(`The value ${printed} of \`observe\` in \`cleanRun\` is not a boolean`));
  });
});
