import {
  distinctEntries,
} from '../clean-run-entry';
import {
  type CleanRunVerdict,
  type ObservedRun,
} from './clean-run-verdict.interfaces';

/**
 * Judges the run of a test. One that did not pass keeps its own error, and one that has to fail (`test.fail()`) is not turned around.
 *
 * @param run the run once the test has ended
 */
export function judgeRun(run: ObservedRun): CleanRunVerdict {
  const {status, expectedStatus, browserName, pages, requests, baseline} = run;
  if (status !== 'passed' || expectedStatus !== 'passed') {
    return {outcome: 'not-judged'};
  }

  if (browserName !== 'chromium') {
    return {outcome: 'unsupported-browser', browserName};
  }

  if (pages === 0 || requests === 0) {
    return {outcome: 'nothing-observed', pages, requests};
  }

  const entries = distinctEntries(run.entries).filter(({kind, text}) => !baseline.some(accepted => accepted.kind === kind && accepted.text === text));
  return entries.length === 0 ? {outcome: 'clean'} : {outcome: 'new-entries', entries};
}

/**
 * Message a test has to fail with, `undefined` if it may pass
 *
 * @param verdict verdict of {@link judgeRun}
 */
export function describeFailure(verdict: CleanRunVerdict): string | undefined {
  switch (verdict.outcome) {
    case 'not-judged':
    case 'clean': {
      return undefined;
    }

    case 'unsupported-browser': {
      return `playwright-clean-run supports Chromium only, not ${verdict.browserName}. Set \`cleanRun: false\` for this project or test.`;
    }

    case 'nothing-observed': {
      return [
        `playwright-clean-run observed ${verdict.pages} page(s) and ${verdict.requests} request(s) in the context of this test.`,
        'It cannot tell whether the run was clean. Set `cleanRun: false` for a test that loads no page.',
      ].join('\n');
    }

    case 'new-entries': {
      return [
        `The test passed, but its page produced new entries (${verdict.entries.length}):`,
        ...verdict.entries.map(({kind, text}) => `  ${kind}  ${text}`),
        'To accept them, run this test locally with UPDATE_CLEAN_RUN_BASELINE=1 and review the baseline diff.',
      ].join('\n');
    }
  }
}
