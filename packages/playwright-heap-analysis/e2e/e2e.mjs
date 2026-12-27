#!/usr/bin/env node
/**
 * Runs `heap.spec.ts` against the packed package with `scripts/packed-e2e.mjs` and judges the run with
 * `check-results.mjs`. The folder kept after a failed run holds the snapshots of the checks that failed or keep them.
 *
 * Usage: node e2e/e2e.mjs [--playwright-version=<version>|latest] [--with-deps] [--repeat-each=<n>]
 */
import process from 'node:process';
import {
  runPackedE2e,
} from '../../../scripts/packed-e2e.mjs';
import {
  checkResults,
} from './check-results.mjs';

/**
 * Files a check leaves behind that took both snapshots and failed or keeps them, sorted
 *
 * @param {string} slug name of the check as in its file names
 */
const allFiles = slug => [`${slug}-after.heapsnapshot`, `${slug}-before.heapsnapshot`, `${slug}-manifest.json`];

/**
 * Files a passed check leaves behind, as it deletes its snapshots
 *
 * @param {string} slug name of the check as in its file names
 */
const manifestOnly = slug => [`${slug}-manifest.json`];

/**
 * Tests of `heap.spec.ts` and how each has to end
 *
 * @type {import('./check-results.mjs').HeapCase[]}
 */
const heapCases = [
  {title: 'console', projects: ['chromium', 'trace'], files: manifestOnly('console')},
  {title: 'console listener', projects: ['chromium'], files: manifestOnly('console-listener')},
  {title: 'clean', projects: ['chromium', 'trace'], files: manifestOnly('clean')},
  {title: 'kept snapshots', projects: ['chromium'], files: allFiles('kept-snapshots')},
  {title: 'warm-up cache', projects: ['chromium'], files: manifestOnly('warm-up-cache')},
  {title: 'bounded cache', projects: ['chromium'], files: manifestOnly('bounded-cache')},
  {title: 'layout shift', projects: ['chromium'], files: manifestOnly('layout-shift')},
  {
    title: 'layout shift classes',
    projects: ['chromium'],
    files: allFiles('layout-shift-classes'),
    reasons: [
      /^LayoutShift: 11 retained, \+10 over 10 repetitions \(\+1 per repetition\)$/m,
      /^LayoutShiftAttribution: 11 retained, \+10 over 10 repetitions \(\+1 per repetition\)$/m,
      // One of the page's own class and one of the browser's, which the page holds itself, next to the prototypes
      /^DOMRectReadOnly: \d+ retained, \+20 over 10 repetitions \(\+2 per repetition\)$/m,
    ],
  },
  {
    title: 'seeded leak',
    projects: ['chromium'],
    files: allFiles('seeded-leak'),
    reasons: [
      /^Error: seeded leak retains objects:$/m,
      /^RetainedRecord: 11 retained, \+10 over 10 repetitions \(\+1 per repetition\)$/m,
      /^detached DOM nodes: \d+ retained, \+\d+ over 10 repetitions/m,
      /^<div>: \d+ retained, \+10 over 10 repetitions/m,
      /^Snapshot before: .+seeded-leak-before\.heapsnapshot$/m,
      /^Snapshot after: .+seeded-leak-after\.heapsnapshot$/m,
    ],
    // Written in `pages/leak.html` only: an attribute, the URL in an attribute and the query of the page
    secrets: ['attributeSecret81ad', 'linkSecret27be', 'urlSecret5f0c'],
  },
  {
    title: 'single class leak',
    projects: ['chromium'],
    files: allFiles('single-class-leak'),
    // The whole list, so the growth `allowed class leak` tolerates is the only one
    reasons: [
      /^Error: single class leak retains objects:\nAllowedRecord: 11 retained, \+10 over 10 repetitions \(\+1 per repetition\)\nSnapshot before: /,
    ],
  },
  {title: 'allowed class leak', projects: ['chromium'], files: manifestOnly('allowed-class-leak')},
  {
    title: 'reload',
    projects: ['chromium'],
    files: ['reload-before.heapsnapshot'],
    reasons: [/^Error: page reloaded or navigated; JS context replaced/m],
  },
];

runPackedE2e({
  packageName: 'playwright-heap-analysis',
  testFiles: ['playwright.config.ts', 'heap.spec.ts', 'pages'],
  judge: ({report, output, repeatEach}) => checkResults(report, {cases: heapCases, repeatEach, output}),
}, process.argv.slice(2));
