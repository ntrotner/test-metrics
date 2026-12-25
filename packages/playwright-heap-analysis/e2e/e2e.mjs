#!/usr/bin/env node
/**
 * Runs `heap.spec.ts` against the packed package, as a user installs it: packs it, installs the tarball and
 * `@playwright/test@<version>` into a scratch folder outside of the repository, where nothing of the workspace
 * resolves, and judges the run with `check-results.mjs`.
 * The scratch folder is removed after a run that passed and kept after one that failed, with the
 * snapshots of the checks that failed or keep them.
 *
 * Usage: node e2e/e2e.mjs [--playwright-version=<version>|latest] [--with-deps] [--repeat-each=<n>]
 * Without the version flag, the version of `@playwright/test` installed for the package is used.
 * `--with-deps` installs the system dependencies of Chromium as well (needs root, for fresh CI runners).
 */
import {
  execFileSync,
  spawnSync,
} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import {
  parseArgs,
} from 'node:util';
import {
  checkResults,
} from './check-results.mjs';

const packageDir = path.join(import.meta.dirname, '..');
const rootDir = path.join(packageDir, '..', '..');

/**
 * What the tests need in the scratch folder; the rest of this folder stays out, as Playwright would apply its `tsconfig.json`
 */
const testFiles = ['playwright.config.ts', 'heap.spec.ts', 'pages'];

/**
 * Upper limit of the captured output of Playwright, in bytes
 */
const maxOutput = 256 * 1024 * 1024;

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
    title: 'reload',
    projects: ['chromium'],
    files: ['reload-before.heapsnapshot'],
    reasons: [/^Error: page reloaded or navigated; JS context replaced/m],
  },
];

/**
 * @param {string[]} args command line arguments
 * @returns {{playwrightVersion: string, withDeps: boolean, repeatEach: number}} parsed arguments
 */
function parseArguments(args) {
  // Throws on an unknown argument
  const {values} = parseArgs({
    args,
    options: {
      'playwright-version': {type: 'string', default: readJson(path.join(packageDir, 'node_modules', '@playwright', 'test', 'package.json')).version},
      'with-deps': {type: 'boolean', default: false},
      'repeat-each': {type: 'string', default: '1'},
    },
  });
  if (values['playwright-version'] === '') {
    throw new Error('--playwright-version needs a value');
  }

  if (!/^[1-9]\d*$/.test(values['repeat-each'])) {
    throw new Error(`--repeat-each needs a positive integer, got ${values['repeat-each']}`);
  }

  return {playwrightVersion: values['playwright-version'], withDeps: values['with-deps'], repeatEach: Number(values['repeat-each'])};
}

/**
 * @param {string} file path of a JSON file
 */
function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/**
 * Run a command that has to succeed
 *
 * @param {string} cwd folder to run it in
 * @param {string} command program to run
 * @param {string[]} args arguments of the program
 */
function runIn(cwd, command, ...args) {
  execFileSync(command, args, {cwd, stdio: 'inherit'});
}

/**
 * Pack the package and install it into the scratch folder, together with Playwright and Chromium
 *
 * @param {string} scratchDir empty folder
 * @param {{playwrightVersion: string, withDeps: boolean}} options version to install and whether to install system dependencies
 */
function prepare(scratchDir, {playwrightVersion, withDeps}) {
  runIn(rootDir, 'pnpm', 'run', 'build');
  runIn(packageDir, 'pnpm', 'pack', '--pack-destination', scratchDir);
  const tarball = fs.readdirSync(scratchDir).find(file => file.endsWith('.tgz'));

  for (const file of testFiles) {
    fs.cpSync(path.join(import.meta.dirname, file), path.join(scratchDir, file), {recursive: true});
  }

  fs.writeFileSync(path.join(scratchDir, 'package.json'), JSON.stringify({name: 'heap-analysis-e2e', private: true, type: 'module'}));
  runIn(scratchDir, 'npm', 'install', '--no-audit', '--no-fund', `./${tarball}`, `@playwright/test@${playwrightVersion}`);
  runIn(scratchDir, 'npx', '--no-install', 'playwright', 'install', ...(withDeps ? ['--with-deps'] : []), 'chromium');
}

/**
 * Files of the installed package that import a private package, which no user can install
 *
 * @param {string} scratchDir folder prepared by `prepare`
 * @returns {string[]} failures
 */
function bundleFailures(scratchDir) {
  const libDir = path.join(scratchDir, 'node_modules', 'playwright-heap-analysis', 'lib');
  return fs.readdirSync(libDir, {recursive: true})
    .filter(file => /\.[jt]s$/.test(file) && /["']@test-metrics\//.test(fs.readFileSync(path.join(libDir, file), 'utf8')))
    .map(file => `lib/${file} of the installed package imports a private package`);
}

/**
 * Run the tests and judge them
 *
 * @param {string} scratchDir folder prepared by `prepare`
 * @param {number} repeatEach how often each test runs
 * @returns {string[]} failures
 */
function runTests(scratchDir, repeatEach) {
  const {stdout, stderr, error} = spawnSync('npx', ['--no-install', 'playwright', 'test', `--repeat-each=${repeatEach}`], {
    cwd: scratchDir, encoding: 'utf8', maxBuffer: maxOutput,
  });
  if (error !== undefined) {
    throw error;
  }

  const output = `${stdout}${stderr}`;
  const reportFile = path.join(scratchDir, 'results.json');
  if (!fs.existsSync(reportFile)) {
    return [`Playwright wrote no report:\n${output}`];
  }

  // The exit code says nothing: the cases that have to fail always fail the run
  const {failures, counts} = checkResults(readJson(reportFile), {cases: heapCases, repeatEach, output});
  if (failures.length > 0) {
    console.log(output);
  }

  console.log(counts.join('\n'));
  return failures;
}

/**
 * @param {string[]} args command line arguments
 */
function main(args) {
  const {repeatEach, ...options} = parseArguments(args);
  const scratchDir = fs.mkdtempSync(path.join(os.tmpdir(), 'playwright-heap-analysis-e2e-'));
  try {
    prepare(scratchDir, options);
    const {version} = readJson(path.join(scratchDir, 'node_modules', '@playwright', 'test', 'package.json'));
    console.log(`Heap analysis e2e against @playwright/test@${version}, ${repeatEach} run(s) per case`);
    const failures = [...bundleFailures(scratchDir), ...runTests(scratchDir, repeatEach)];
    if (failures.length > 0) {
      throw new Error(`Heap analysis e2e failed against @playwright/test@${version}:\n${failures.map(failure => `- ${failure}`).join('\n')}`);
    }

    console.log(`Heap analysis e2e passed against @playwright/test@${version}`);
  } catch (error) {
    console.error(`Kept for a look: ${scratchDir}`);
    throw error;
  }

  fs.rmSync(scratchDir, {recursive: true, force: true});
}

try {
  main(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
