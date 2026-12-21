#!/usr/bin/env node
/**
 * Runs the Playwright projects of `example/` against the packed reporter, as a user installs it.
 * Packs `packages/playwright-performance-reporter`, installs the tarball and `@playwright/test@<version>` into the
 * scratch folder `example/.e2e/playwright-<version>/`, runs the example configs there and fails on a
 * non-zero exit of Playwright or a report file that one of the configs declares but that was not written.
 * A config of `expectedFailures` is the opposite: it passes only if its passing tests fail the run for the expected reason.
 *
 * Usage: node scripts/e2e.mjs [--playwright-version=<version>|latest] [--with-deps]
 * Without the version flag, the version of `@playwright/test` installed for the reporter is used.
 * `--with-deps` installs the system dependencies of Chromium as well (needs root, for fresh CI runners).
 */
import {
  execFileSync,
  spawnSync,
} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import {
  fileURLToPath,
  pathToFileURL,
} from 'node:url';

const rootDir = fileURLToPath(new URL('..', import.meta.url));
const exampleDir = path.join(rootDir, 'example');
const reporterDir = path.join(rootDir, 'packages', 'playwright-performance-reporter');

/**
 * Configs of the example that the suite runs
 */
const configs = [
  'playwright.config.ts',
  'playwright.multi-worker.config.ts',
  'playwright.fixture-mode.config.ts',
  'playwright.budget-failure.config.ts',
];

/**
 * Configs whose run has to fail although their tests pass, with the output of every reason and the results of
 * Playwright's JSON reporter that tell it from a failing test
 */
export const expectedFailures = {
  'playwright.budget-failure.config.ts': {
    reasons: [
      // The static budget
      /Budget violation: metric "JSHeapUsedSize" = \d+ > 1 \(bytes\) \(test:/,
      // The relative budget, against the committed baseline runs
      /Budget violation: metric "JSHeapUsedSize" = \d+ > [\d.]+ \(bytes\) \(baseline [\d.]+ \+ 50% allowed, change \+[\d.]+%, median of 3 run\(s\) under "unthrottled"\)/,
    ],
    results: 'example-budget-failure-results.json',
  },
};

/**
 * Configs whose JSON aggregate report has to hold a snapshot of the example's snapshot observer under a step
 */
export const expectedSnapshots = {
  'playwright.config.ts': {report: 'example-json-aggregate.json', step: 'Open profile', snapshot: 'pageSummary'},
};

/**
 * Options of the presenters that name a written report file
 */
const reportFilePattern = /(?:outputFile|visualReportOutputFile|jsonReportOutputFile):\s*'([^']+)'/g;

/**
 * Relative imports of a config, e.g. its shared reporter options
 */
const localImportPattern = /from\s+'(\.\/[^']+)'/g;

/**
 * @param {string[]} args command line arguments
 * @returns {{playwrightVersion: string | undefined, withDeps: boolean}} parsed arguments
 */
export function parseArguments(args) {
  let playwrightVersion;
  let withDeps = false;
  for (const argument of args) {
    if (argument === '--with-deps') {
      withDeps = true;
      continue;
    }

    if (!argument.startsWith('--playwright-version=')) {
      throw new Error(`Unknown argument ${argument}`);
    }

    playwrightVersion = argument.slice('--playwright-version='.length);
    if (!playwrightVersion) {
      throw new Error('--playwright-version needs a value');
    }
  }

  return {playwrightVersion, withDeps};
}

/**
 * Newest version of the output of `npm view <package>@<range> version --json`
 *
 * @param {string} json versions in ascending order, or a single version
 */
export function latestVersion(json) {
  const versions = JSON.parse(json);
  return Array.isArray(versions) ? versions.at(-1) : versions;
}

/**
 * Report files the presenters of a config write, read from the config and the files it imports relatively
 *
 * @param {string} configPath path of the Playwright config
 * @returns {string[]} sorted file names
 */
export function expectedReports(configPath) {
  const source = fs.readFileSync(configPath, 'utf8');
  const sources = [source];
  for (const [, specifier] of source.matchAll(localImportPattern)) {
    const imported = path.resolve(path.dirname(configPath), specifier.replace(/\.js$/, ''));
    const file = [imported, `${imported}.ts`].find(candidate => fs.existsSync(candidate) && fs.statSync(candidate).isFile());
    if (file) {
      sources.push(fs.readFileSync(file, 'utf8'));
    }
  }

  const reports = new Set(sources.flatMap(text => [...text.matchAll(reportFilePattern)].map(([, file]) => file)));
  return [...reports].toSorted((a, b) => a.localeCompare(b));
}

/**
 * @typedef {{stats?: {expected?: number, unexpected?: number}}} PlaywrightResults counts of Playwright's JSON reporter
 */

/**
 * Failures of a config that has to fail: it passes only if Playwright exits non-zero, the output names every expected
 * reason and every test passed, so a failing test, a crash or a skipped rule doesn't count as the expected failure
 *
 * @param {string} config file name of the config
 * @param {{reasons: RegExp[]}} expectation entry of `expectedFailures`
 * @param {{status: number, output: string, results: PlaywrightResults | undefined}} run exit code, output and parsed JSON results of Playwright
 * @returns {string[]} failures
 */
export function checkExpectedFailure(config, {reasons}, {status, output, results}) {
  const failures = [];
  if (status === 0) {
    failures.push(`${config}: Playwright exited with 0, but the run has to fail`);
  }

  for (const reason of reasons.filter(candidate => !candidate.test(output))) {
    failures.push(`${config}: the output does not match ${reason}`);
  }

  if (results?.stats === undefined) {
    failures.push(`${config}: the JSON results of Playwright are missing`);
  } else {
    const {expected = 0, unexpected = 0} = results.stats;
    if (expected === 0 || unexpected > 0) {
      failures.push(`${config}: ${unexpected} of ${expected + unexpected} test(s) failed, but every test has to pass`);
    }
  }

  return failures;
}

/**
 * Failures of a JSON aggregate report that has to hold a snapshot: one of the `TargetMetric`s of the step has to carry
 * it as an object, so a dropped, renamed or flattened snapshot or one under another step fails
 *
 * @param {string} config file name of the config
 * @param {{report: string, step: string, snapshot: string}} expectation entry of `expectedSnapshots`
 * @param {string | undefined} json content of the report, undefined if it was not written
 * @returns {string[]} failures
 */
export function checkSnapshots(config, {report, step, snapshot}, json) {
  if (json === undefined) {
    return [`${config}: ${report} was not written`];
  }

  let aggregate;
  try {
    aggregate = JSON.parse(json);
  } catch {
    return [`${config}: ${report} is no valid JSON`];
  }

  const targetMetrics = Object.values(aggregate ?? {})
    .flatMap(testCase => Object.values(testCase ?? {}))
    .filter(entry => entry?.name === step)
    .flatMap(entry => [...(entry.startMetrics ?? []), ...(entry.samplingMetrics ?? []), ...(entry.stopMetrics ?? [])]);
  const found = targetMetrics.some(targetMetric => {
    const value = targetMetric?.snapshots?.[snapshot];
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  });
  return found ? [] : [`${config}: ${report} holds no object snapshot "${snapshot}" under the step "${step}"`];
}

/**
 * Whether a parsed JSON value holds the key `snapshots` at any depth
 *
 * @param {unknown} value parsed JSON
 * @returns {boolean} whether a `snapshots` key was found
 */
function holdsSnapshotsKey(value) {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  return Object.hasOwn(value, 'snapshots') || Object.values(value).some(nested => holdsSnapshotsKey(nested));
}

/**
 * Failures of a JSON report of a config without snapshots: no `snapshots` key may appear at any depth, so snapshots
 * that leak while they are disabled fail. A report that was not written is already reported as missing
 *
 * @param {string} config file name of the config
 * @param {string} report file name of the report
 * @param {string | undefined} json content of the report, undefined if it was not written
 * @returns {string[]} failures
 */
export function checkNoSnapshots(config, report, json) {
  if (json === undefined) {
    return [];
  }

  let parsed;
  try {
    parsed = JSON.parse(json);
  } catch {
    return [`${config}: ${report} is no valid JSON`];
  }

  return holdsSnapshotsKey(parsed) ? [`${config}: ${report} holds a snapshots key, but the config records no snapshots`] : [];
}

/**
 * Content of a report written into the scratch folder, undefined if it was not written
 *
 * @param {string} scratchDir folder prepared by `prepareScratch`
 * @param {string} report file name of the report
 * @returns {string | undefined} content
 */
function readReport(scratchDir, report) {
  const reportPath = path.join(scratchDir, report);
  return fs.existsSync(reportPath) ? fs.readFileSync(reportPath, 'utf8') : undefined;
}

/**
 * Snapshot failures of a config: the config with an entry in `expectedSnapshots` has to write its snapshot, every
 * other config may write no `snapshots` key into any of its JSON reports
 *
 * @param {string} config file name of the config
 * @param {string} scratchDir folder prepared by `prepareScratch`
 * @param {string[]} reports report files the config declares
 * @returns {string[]} failures
 */
function checkSnapshotReports(config, scratchDir, reports) {
  const expectation = expectedSnapshots[config];
  if (expectation) {
    return checkSnapshots(config, expectation, readReport(scratchDir, expectation.report));
  }

  return reports
    .filter(report => report.endsWith('.json'))
    .flatMap(report => checkNoSnapshots(config, report, readReport(scratchDir, report)));
}

/**
 * Run a command with the output of the terminal, its exit code
 *
 * @param {string} command executable
 * @param {string[]} args arguments
 * @param {string} cwd working directory
 */
function run(command, args, cwd) {
  console.log(`\n$ ${command} ${args.join(' ')}  (in ${path.relative(rootDir, cwd) || '.'})`);
  return spawnSync(command, args, {cwd, stdio: 'inherit'}).status ?? 1;
}

/**
 * Run a command like `run`, and return its standard output as well
 *
 * @param {string} command executable
 * @param {string[]} args arguments
 * @param {string} cwd working directory
 * @returns {{status: number, output: string}} exit code and standard output
 */
function runAndCapture(command, args, cwd) {
  console.log(`\n$ ${command} ${args.join(' ')}  (in ${path.relative(rootDir, cwd) || '.'})`);
  const {status, stdout} = spawnSync(command, args, {cwd, stdio: ['inherit', 'pipe', 'inherit'], encoding: 'utf8'});
  process.stdout.write(stdout ?? '');
  return {status: status ?? 1, output: stdout ?? ''};
}

/**
 * Results of Playwright's JSON reporter, or undefined if the file is missing or invalid
 *
 * @param {string} file path of the file
 * @returns {PlaywrightResults | undefined} parsed results
 */
function readResults(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return undefined;
  }
}

/**
 * Run a command that has to succeed for the suite to make sense
 *
 * @param {string} command executable
 * @param {string[]} args arguments
 * @param {string} cwd working directory
 */
function runOrThrow(command, args, cwd) {
  const status = run(command, args, cwd);
  if (status !== 0) {
    throw new Error(`${command} ${args.join(' ')} exited with ${status}`);
  }
}

/**
 * Version of Playwright to test against
 *
 * @param {string | undefined} requested version of the command line, `latest` for the newest 1.x
 */
function resolvePlaywrightVersion(requested) {
  if (requested === undefined) {
    return JSON.parse(fs.readFileSync(path.join(reporterDir, 'node_modules', '@playwright', 'test', 'package.json'), 'utf8')).version;
  }

  if (requested === 'latest') {
    return latestVersion(execFileSync('npm', ['view', '@playwright/test@1', 'version', '--json'], {encoding: 'utf8'}));
  }

  return requested;
}

/**
 * Scratch folder with the example's configs and tests, and the packed reporter as its dependency
 *
 * @param {string} version version of Playwright
 * @param {boolean} withDeps whether to install the system dependencies of Chromium as well, which needs root
 */
function prepareScratch(version, withDeps) {
  const scratchDir = path.join(exampleDir, '.e2e', `playwright-${version}`);
  fs.rmSync(scratchDir, {recursive: true, force: true});
  fs.mkdirSync(scratchDir, {recursive: true});

  for (const entry of fs.readdirSync(exampleDir, {withFileTypes: true})) {
    if ((entry.isFile() && entry.name.endsWith('.ts')) || (entry.isDirectory() && entry.name.startsWith('tests'))) {
      fs.cpSync(path.join(exampleDir, entry.name), path.join(scratchDir, entry.name), {recursive: true});
    }
  }

  runOrThrow('pnpm', ['run', 'build'], rootDir);
  const {name, version: reporterVersion} = JSON.parse(fs.readFileSync(path.join(reporterDir, 'package.json'), 'utf8'));
  runOrThrow('pnpm', ['pack', '--pack-destination', scratchDir], reporterDir);
  const tarball = `${name}-${reporterVersion}.tgz`;

  fs.writeFileSync(path.join(scratchDir, 'package.json'), JSON.stringify({
    name: 'playwright-performance-reporter-e2e',
    private: true,
    dependencies: {
      '@playwright/test': version,
      [name]: `file:./${tarball}`,
    },
  }, null, 2));
  runOrThrow('npm', ['install', '--no-audit', '--no-fund', '--no-package-lock'], scratchDir);
  runOrThrow('npx', ['--no-install', 'playwright', 'install', ...(withDeps ? ['--with-deps'] : []), 'chromium'], scratchDir);
  return scratchDir;
}

/**
 * Run every config and collect what failed
 *
 * @param {string} scratchDir folder prepared by `prepareScratch`
 * @returns {string[]} failures
 */
function runConfigs(scratchDir) {
  const failures = [];
  for (const config of configs) {
    const reports = expectedReports(path.join(scratchDir, config));
    for (const report of reports) {
      fs.rmSync(path.join(scratchDir, report), {force: true});
    }

    const args = ['--no-install', 'playwright', 'test', '--config', config];
    const expectation = expectedFailures[config];
    if (expectation) {
      const {status, output} = runAndCapture('npx', args, scratchDir);
      const results = readResults(path.join(scratchDir, expectation.results));
      failures.push(...checkExpectedFailure(config, expectation, {status, output, results}));
    } else {
      const status = run('npx', args, scratchDir);
      if (status !== 0) {
        failures.push(`${config}: Playwright exited with ${status}`);
      }
    }

    for (const missing of reports.filter(report => !fs.existsSync(path.join(scratchDir, report)))) {
      failures.push(`${config}: report ${missing} was not written`);
    }

    failures.push(...checkSnapshotReports(config, scratchDir, reports));
  }

  return failures;
}

function main(args) {
  const {playwrightVersion, withDeps} = parseArguments(args);
  const version = resolvePlaywrightVersion(playwrightVersion);
  console.log(`E2e suite against @playwright/test@${version}`);
  const scratchDir = prepareScratch(version, withDeps);
  const failures = runConfigs(scratchDir);
  if (failures.length > 0) {
    console.error(`\nE2e suite failed against @playwright/test@${version}:\n${failures.map(failure => `- ${failure}`).join('\n')}`);
    return 1;
  }

  console.log(`\nE2e suite passed against @playwright/test@${version}`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
