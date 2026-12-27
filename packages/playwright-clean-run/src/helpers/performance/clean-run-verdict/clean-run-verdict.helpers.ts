import {
  inspect,
} from 'node:util';
import {
  distinctEntries,
  type CleanRunEntry,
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
 * Lines that name the entries, the same whether they fail the test or not
 *
 * @param entries entries in the order they are named
 */
function entryLines(entries: readonly CleanRunEntry[]): string[] {
  return entries.map(({kind, text}) => `  ${kind}  ${text}`);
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
        ...entryLines(verdict.entries),
        'To accept them, run this test locally with UPDATE_CLEAN_RUN_BASELINE=1 and review the baseline diff.',
      ].join('\n');
    }
  }
}

/**
 * Report of the new entries of a test that only observes them. It does not say how to accept them, as such a test never writes a baseline.
 *
 * @param entries new entries of {@link judgeRun}
 */
export function describeObserved(entries: readonly CleanRunEntry[]): string {
  return [`New entries observed (${entries.length}), not failing the test:`, ...entryLines(entries)].join('\n');
}

/**
 * Checks `observe` at runtime, as a config in JavaScript has no types and a truthy text like `'false'` would silently fail no test
 *
 * @param value value as the user wrote it, off without one
 * @throws if it is not a boolean
 */
export function parseObserve(value: unknown = false): boolean {
  if (typeof value !== 'boolean') {
    throw new TypeError(`The value ${inspect(value)} of \`observe\` in \`cleanRun\` is not a boolean`);
  }

  return value;
}
