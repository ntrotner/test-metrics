#!/usr/bin/env node
/**
 * Runs `clean-run.spec.ts` against the packed package with `scripts/packed-e2e.mjs` and judges the run with `check-results.mjs`.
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

const consoleError = newEntries('console-error  The cart is broken {items: 2}');
const ownError = ['Error: the assertion of the test'];

/**
 * Tests of `clean-run.spec.ts` and how each has to end
 *
 * @type {import('./check-results.mjs').CleanRunCase[]}
 */
const cleanRunCases = [
  {title: 'clean'},
  {title: 'console error @off', status: 'failed', message: consoleError},
  {title: 'console error @off', project: 'off'},
  {title: 'uncaught error', status: 'failed', message: newEntries('page-error  TypeError: the total is undefined')},
  // Chrome prints a console error of its own as well, which is none of the page
  {title: 'not found', status: 'failed', message: newEntries('http-error  GET /missing 404')},
  {title: 'seeded', status: 'failed', message: newEntries('console-error  The cart is broken', 'duplicate-get  GET /clean', 'http-error  GET /missing 404')},
  {title: 'first page not found', status: 'failed', message: newEntries('http-error  GET /missing 404')},
  {title: 'failed request', status: 'failed', message: newEntries('request-failed  POST /refused net::ERR_CONNECTION_REFUSED')},
  {title: 'polling'},
  {title: 'left while loading'},
  {title: 'redirect'},
  {title: 'popup', status: 'failed', message: consoleError},
  {
    title: 'secrets',
    status: 'failed',
    message: newEntries(
      'console-error  GET https://api.clean-run.test/reports',
      'console-error  GET https://api.clean-run.test/reset/:id',
      'console-error  login failed with password=[masked]',
      'console-error  sent [masked]',
      'console-error  session [jwt] has expired',
      'duplicate-get  GET /reset/:id',
      'http-error  GET /reset/:id 404',
      'page-error  Error: no session',
      'request-failed  GET https://api.clean-run.test/refused/:id net::ERR_CONNECTION_REFUSED',
    ),
  },
  {title: 'no page', status: 'failed', message: nothingObserved(0, 0)},
  {title: 'no request', status: 'failed', message: nothingObserved(1, 0)},
  {title: 'failed', status: 'failed', message: ownError},
  {title: 'expected to fail', status: 'failed', message: ownError},
  {title: 'off by test.use'},
  {title: 'merged', status: 'failed', message: consoleError},
];

/**
 * Tokens the page `secrets` prints, read from it, as the tests and their report must not hold them
 */
const secrets = fs.readFileSync(path.join(import.meta.dirname, 'pages', 'secrets.html'), 'utf8').match(/\w+Secret\w+|eyJ[\w.-]+/g) ?? [];

runPackedE2e({
  packageName: 'playwright-clean-run',
  testFiles: ['playwright.config.ts', 'clean-run.spec.ts', 'pages'],
  judge: ({report, output, repeatEach}) => checkResults(report, {
    cases: cleanRunCases, secrets, repeatEach, output,
  }),
}, process.argv.slice(2));
