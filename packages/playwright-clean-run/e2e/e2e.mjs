#!/usr/bin/env node
/**
 * Runs `clean-run.spec.ts`, then `accept*.spec.ts` several times, against the packed package with `scripts/packed-e2e.mjs`.
 * `check-results.mjs` judges how the tests ended, `check-baselines.mjs` the baselines they left behind.
 *
 * Usage: node e2e/e2e.mjs [--playwright-version=<version>|latest] [--with-deps] [--repeat-each=<n>]
 */
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import {
  runPackedE2e,
} from '../../../scripts/packed-e2e.mjs';
import {
  checkBaselines,
} from './check-baselines.mjs';
import {
  checkResults,
} from './check-results.mjs';

/**
 * Message of a test that passed on a page with new entries
 *
 * @param {string[]} entries lines of the entries in their order
 */
const newEntries = (...entries) => [
  `Error: The test passed, but its page produced new entries (${entries.length}):`,
  ...entries.map(entry => `  ${entry}`),
  'To accept them, run this test locally with UPDATE_CLEAN_RUN_BASELINE=1 and review the baseline diff.',
];

const nothingObserved = (pages, requests) => [
  `Error: playwright-clean-run observed ${pages} page(s) and ${requests} request(s) in the context of this test.`,
  'It cannot tell whether the run was clean. Set `cleanRun: false` for a test that loads no page.',
];

const consoleErrorEntry = 'console-error  The cart is broken {items: 2}';
const consoleError = newEntries(consoleErrorEntry);

/**
 * Entries of the page `seeded`
 */
const seededEntries = ['console-error  The cart is broken', 'duplicate-get  GET /clean', 'http-error  GET /missing 404'];
const seeded = newEntries(...seededEntries);

/**
 * Message of a test whose `ignore` would ignore everything
 *
 * @param {string} pattern pattern as it is printed
 * @param {string} list name of its list
 * @param {string} subject what the list matches
 */
const catchAll = (pattern, list, subject) => `Error: The pattern ${pattern} in \`ignore.${list}\` of \`cleanRun\` matches every ${subject}. `
  + 'Name what to ignore, or set `cleanRun: false` to turn the check off.';

const ownError = ['Error: the assertion of the test'];

const watchedLate = 'Error: watchContext() of playwright-clean-run has to be called before a page of the context leaves about:blank, '
  + 'as what happened before is lost. Call it right after browser.newContext().';

/**
 * Entries of the page `secrets`
 */
const secretEntries = [
  'console-error  GET https://api.clean-run.test/reports',
  'console-error  GET https://api.clean-run.test/reset/:id',
  'console-error  login failed with password=[masked]',
  'console-error  sent [masked]',
  'console-error  session [jwt] has expired',
  'duplicate-get  GET /reset/:id',
  'http-error  GET /reset/:id 404',
  'page-error  Error: no session',
  'request-failed  GET https://api.clean-run.test/refused/:id net::ERR_CONNECTION_REFUSED',
];

/**
 * Entries of the page `third-party` with both opt-in kinds
 */
const thirdPartyEntries = [
  'console-warning  sent [masked]',
  'unexpected-host  http://:id.clean-run.test',
  'unexpected-host  http://cdn.clean-run.test',
  'unexpected-host  http://frame.clean-run.test',
];

/**
 * Entries the checks of `custom-checks.ts` report for the page `custom-checks`
 */
const customEntries = [
  'app:deprecated-api  /v1/:id/clean sent [masked]',
  'app:deprecation-log  Deprecated: login failed with password=[masked]',
];

const malformedBaseline = 'clean-run.spec.ts-clean-run/malformed-baseline-7ef49ca7e5d2-chromium.json';

/**
 * Baselines committed next to `clean-run.spec.ts`, which no run may change
 */
const committedBaselines = Object.fromEntries(['clean-run.spec.ts-clean-run/known-entries-pass-33bfd88c1221-chromium.json', malformedBaseline]
  .map(file => [file, fs.readFileSync(path.join(import.meta.dirname, file), 'utf8')]));

/**
 * Tests of `clean-run.spec.ts` and how each has to end
 *
 * @param {string} specDir folder the tests ran in
 * @returns {import('./check-results.mjs').CleanRunCase[]}
 */
const cleanRunCases = specDir => [
  {title: 'clean'},
  {title: 'console error @off', status: 'failed', message: consoleError},
  {title: 'console error @off', project: 'off'},
  {title: 'uncaught error', status: 'failed', message: newEntries('page-error  TypeError: the total is undefined')},
  // Chrome prints a console error of its own as well, which is none of the page
  {title: 'not found', status: 'failed', message: newEntries('http-error  GET /missing 404')},
  {title: 'seeded', status: 'failed', message: seeded},
  {title: 'first page not found', status: 'failed', message: newEntries('http-error  GET /missing 404')},
  {title: 'failed request', status: 'failed', message: newEntries('request-failed  POST /refused net::ERR_CONNECTION_REFUSED')},
  {title: 'polling'},
  {title: 'left while loading'},
  {title: 'redirect'},
  {title: 'popup', status: 'failed', message: consoleError},
  {
    title: 'secrets',
    status: 'failed',
    message: newEntries(...secretEntries),
  },
  // One of its accepted entries is gone from the page
  {title: 'known entries pass'},
  {
    title: 'malformed baseline',
    status: 'failed',
    message: [`Error: playwright-clean-run could not read the baseline ${path.join(specDir, malformedBaseline)}: its entries are not a list`],
  },
  {title: 'no page', status: 'failed', message: nothingObserved(0, 0)},
  {title: 'no request', status: 'failed', message: nothingObserved(1, 0)},
  {title: 'failed', status: 'failed', message: ownError},
  {title: 'expected to fail', status: 'failed', message: ownError},
  {title: 'off by test.use'},
  {title: 'ignored by the config @ignoring', status: 'failed', message: consoleError},
  {title: 'ignored by the config @ignoring', project: 'ignoring', ignored: 1},
  {title: 'unrelated ignore @ignoring', status: 'failed', message: seeded},
  {
    title: 'unrelated ignore @ignoring', project: 'ignoring', status: 'failed', message: seeded,
  },
  {title: 'all ignored', ignored: 3},
  {title: 'ignored but failed', status: 'failed', message: ownError},
  {title: 'secrets ignored', ignored: secretEntries.length},
  {title: 'catch-all URL', status: 'failed', message: [catchAll('\'/\'', 'url', 'URL')]},
  {title: 'catch-all message', status: 'failed', message: [catchAll('/.*/', 'message', 'message')]},
  // The page `clean` warns as well, but only a test that enables the kind sees it
  {title: 'warning', status: 'failed', message: newEntries('console-warning  careful')},
  {title: 'third party unchecked'},
  {title: 'third party', status: 'failed', message: newEntries(...thirdPartyEntries)},
  {title: 'visited origin'},
  {title: 'extra kinds ignored', ignored: thirdPartyEntries.length},
  {
    title: 'unknown kind',
    status: 'failed',
    message: ['TypeError: The value \'console-warnings\' in `extraKinds` of `cleanRun` is not one of \'console-warning\', \'unexpected-host\''],
  },
  {title: 'second context', status: 'failed', message: consoleError},
  {title: 'context closed early', status: 'failed', message: newEntries('page-error  TypeError: the total is undefined')},
  {title: 'watched twice'},
  {title: 'watched twice with an error', status: 'failed', message: consoleError},
  {title: 'own context only'},
  {title: 'watched with a blank page', status: 'failed', message: consoleError},
  {title: 'watched late', status: 'failed', message: [watchedLate]},
  {title: 'watch turned off'},
  {title: 'observed', observed: seededEntries},
  {title: 'observed secrets', observed: secretEntries},
  {title: 'observed no request', status: 'failed', message: nothingObserved(1, 0)},
  {title: 'observed but failed', status: 'failed', message: ownError},
  {title: 'observe not a boolean', status: 'failed', message: ['TypeError: The value \'true\' of `observe` in `cleanRun` is not a boolean']},
  {title: 'check of the config @checks'},
  {
    title: 'check of the config @checks', project: 'checks', status: 'failed', message: newEntries(...customEntries),
  },
  {title: 'custom checks', status: 'failed', message: newEntries(...customEntries)},
  {title: 'custom checks in a watched context', status: 'failed', message: newEntries(...customEntries)},
  {title: 'custom checks ignored', ignored: customEntries.length},
  {title: 'custom checks observed', observed: customEntries},
  {
    title: 'invalid check name',
    status: 'failed',
    message: ['TypeError: The name \'App:price\' in `cleanRunChecks` is not `namespace:kind` with lowercase letters, digits and \'-\' on both sides'],
  },
  {title: 'invalid check turned off'},
  {title: 'check not a function', status: 'failed', message: ['TypeError: The check \'app:price\' in `cleanRunChecks` is not a function']},
  {
    title: 'check that throws',
    status: 'failed',
    message: ['Error: The check \'app:price\' in `cleanRunChecks` threw an error. It is not shown, as it may hold data of the page.'],
  },
  {
    title: 'check that rejects',
    status: 'failed',
    message: ['Error: The check \'app:price\' in `cleanRunChecks` returned a promise. A check has to be synchronous; its listeners may be async.'],
  },
  {title: 'merged', status: 'failed', message: consoleError},
];

/**
 * Tokens the pages `secrets`, `third-party` and `custom-checks` print or send, read from them, and the ones the broken checks of
 * `clean-run.spec.ts` join, as the tests and their report must not hold them
 */
const secrets = [
  ...['secrets.html', 'third-party.html', 'custom-checks.html']
    .flatMap(page => fs.readFileSync(path.join(import.meta.dirname, 'pages', page), 'utf8').match(/\w+Secret\w+|hostsecret\w+|eyJ[\w.-]+/g) ?? []),
  'thrownSecret4a',
  'rejectedSecret5b',
];

/**
 * Text of a baseline with the entries of a failure message
 *
 * @param {string[]} entries lines of the entries in their order
 */
const baselineOf = entries => `${JSON.stringify({
  version: 1,
  entries: entries.map(entry => entry.split('  ')).map(([kind, text]) => ({kind, text})),
}, undefined, 2)}\n`;

/**
 * Baseline of the page `console-error`, as a literal: its exact text is what gets committed
 */
const consoleErrorBaseline = `{
  "version": 1,
  "entries": [
    {
      "kind": "console-error",
      "text": "The cart is broken {items: 2}"
    }
  ]
}
`;

/**
 * Entries of the page `seeded` without the ignored one
 */
const partlyEntries = ['duplicate-get  GET /clean', 'http-error  GET /missing 404'];

const pageBaselines = {
  'accept.spec.ts-clean-run/custom-checks-cdad28098b9d-chromium.json': baselineOf(customEntries),
  'accept.spec.ts-clean-run/extra-kinds-cbb32fbb1c9f-chromium.json': baselineOf(thirdPartyEntries),
  'accept.spec.ts-clean-run/partly-ignored-f02dd28140b8-chromium.json': baselineOf(partlyEntries),
  'accept.spec.ts-clean-run/secrets-2bfcb01cbc25-chromium.json': baselineOf(secretEntries),
};

/**
 * Baselines of the test that two spec files share, in two projects
 */
const flowBaselines = Object.fromEntries(['accept.spec.ts', 'accept-again.spec.ts'].flatMap(file => [
  [`${file}-clean-run/logs-an-error-projects-ce8c5693f3ff-chromium.json`, consoleErrorBaseline],
  [`${file}-clean-run/logs-an-error-projects-2d773076c7a1-mobile-chrome.json`, consoleErrorBaseline],
]));

/**
 * Judge of a run, with the baselines there are after it
 *
 * @param {(specDir: string) => import('./check-results.mjs').CleanRunCase[]} casesIn tests of the run and how each has to end
 * @param {Record<string, string>} baselines text of the baselines besides the committed ones
 * @returns {import('../../../scripts/packed-e2e.mjs').Judge}
 */
const judgeOf = (casesIn, baselines) => ({
  report, output, repeatEach, scratchDir,
}) => {
  // Playwright names files by their real path, which a temporary folder may not be
  const specDir = fs.realpathSync(scratchDir);
  const {failures, counts} = checkResults(report, {
    cases: casesIn(specDir), secrets, repeatEach, output,
  });
  return {failures: [...failures, ...checkBaselines(specDir, {files: {...committedBaselines, ...baselines}, secrets})], counts};
};

/**
 * Run of `accept*.spec.ts`. Its tests that end on their own, see nothing or only observe do so in every run.
 *
 * @param {object} run the run and what has to come of it
 * @param {string} run.name name of the run
 * @param {string[]} [run.args] further arguments of Playwright
 * @param {Record<string, string>} [run.env] environment variables of the run
 * @param {{status?: string, message?: string[]}} [run.flow] how the shared test has to end, passed without it
 * @param {{status?: string, message?: string[]}} [run.partly] how the test that ignores the console error of the page `seeded` has to end, passed without it
 * @param {{status?: string, message?: string[]}} [run.secrets] how the test on the page `secrets` has to end, passed without it
 * @param {{status?: string, message?: string[]}} [run.extra] how the test with both opt-in kinds has to end, passed without it
 * @param {{status?: string, message?: string[]}} [run.custom] how the test with the checks of `custom-checks.ts` has to end, passed without it
 * @param {Record<string, string>} run.baselines text of the baselines there are after the run
 * @returns {import('../../../scripts/packed-e2e.mjs').SuiteRun}
 */
const acceptRun = ({
  name, args = [], env = {}, flow = {}, partly = {}, secrets: secretsEnd = {}, extra = {}, custom = {}, baselines,
}) => ({
  name,
  args: [String.raw`accept.*\.spec\.ts`, ...args],
  env,
  judge: judgeOf(() => [
    {title: 'logs an error @projects', specFiles: 2, ...flow},
    {
      title: 'logs an error @projects', project: 'mobile chrome', specFiles: 2, ...flow,
    },
    {title: 'secrets', ...secretsEnd},
    {title: 'extra kinds', ...extra},
    {title: 'custom checks', ...custom},
    {title: 'partly ignored', ignored: 1, ...partly},
    // Passes in every run, also where an update is refused, and never has a baseline
    {title: 'observed', observed: [consoleErrorEntry]},
    {title: 'failed', status: 'failed', message: ownError},
    {title: 'skipped', status: 'skipped'},
    {title: 'no request', status: 'failed', message: nothingObserved(1, 0)},
  ], baselines),
});

const update = {UPDATE_CLEAN_RUN_BASELINE: '1'};
const refused = {status: 'failed', message: ['Error: UPDATE_CLEAN_RUN_BASELINE=1 is refused, as CI is set. Accept entries locally and commit the baseline; CI only compares.']};

runPackedE2e({
  packageName: 'playwright-clean-run',
  testFiles: ['playwright.config.ts', 'open-page.ts', 'custom-checks.ts', 'accept-flow.ts', 'accept.spec.ts', 'accept-again.spec.ts', 'clean-run.spec.ts', 'clean-run.spec.ts-clean-run', 'pages'],
  runs: [
    {name: 'compare', args: [String.raw`clean-run\.spec\.ts`], judge: judgeOf(cleanRunCases, {})},
    acceptRun({
      name: 'update snapshots',
      args: ['--update-snapshots=all'],
      flow: {status: 'failed', message: consoleError},
      secrets: {status: 'failed', message: newEntries(...secretEntries)},
      partly: {status: 'failed', message: newEntries(...partlyEntries)},
      extra: {status: 'failed', message: newEntries(...thirdPartyEntries)},
      custom: {status: 'failed', message: newEntries(...customEntries)},
      baselines: {},
    }),
    acceptRun({
      name: 'update in CI', env: {...update, CI: '1'}, flow: refused, secrets: refused, partly: refused, extra: refused, custom: refused, baselines: {},
    }),
    acceptRun({name: 'update', env: update, baselines: {...flowBaselines, ...pageBaselines}}),
    acceptRun({name: 'compare with accepted', baselines: {...flowBaselines, ...pageBaselines}}),
    acceptRun({name: 'update once fixed', env: {...update, CLEAN_RUN_PAGE: 'clean'}, baselines: pageBaselines}),
  ],
}, process.argv.slice(2));
