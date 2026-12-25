/**
 * Runs the e2e suite of a published package against its tarball, as a user installs it: builds and packs the package,
 * installs the tarball and `@playwright/test@<version>` into a scratch folder outside of the repository, where nothing
 * of the workspace resolves, and runs the tests there. What the results have to be is up to the judge of the suite.
 * The scratch folder is removed after a run that passed and kept after one that failed.
 * The suite of the reporter, `scripts/e2e.mjs`, runs the example projects and does not use it.
 *
 * Arguments: [--playwright-version=<version>|latest] [--with-deps] [--repeat-each=<n>]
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

const rootDir = path.join(import.meta.dirname, '..');

/**
 * Upper limit of the captured output of Playwright, in bytes
 */
const maxOutput = 256 * 1024 * 1024;

/**
 * @typedef {object} Suite e2e suite of a published package
 * @property {string} packageName name of the package and of its folder in `packages/`
 * @property {string[]} testFiles what the tests need of the `e2e/` folder of the package, with a config whose JSON reporter writes `results.json`; the rest stays out, as Playwright would apply its `tsconfig.json`
 * @property {Judge} [judge] says how the only run ended, without `runs`
 * @property {SuiteRun[]} [runs] runs of Playwright in the same folder, one after the other, so a run finds the files of the ones before
 */

/**
 * @typedef {object} SuiteRun one run of Playwright
 * @property {string} [name] name for its failures and counts, needed only if there are several
 * @property {string[]} [args] arguments for `playwright test`
 * @property {Record<string, string>} [env] environment variables on top of the inherited ones
 * @property {Judge} judge says how the run ended
 */

/**
 * Variables of the caller that change how a baseline is treated, so only the runs of a suite may set them: `CI` is set in the release
 */
const ownVariables = new Set(['CI', 'UPDATE_CLEAN_RUN_BASELINE']);

/**
 * @param {string[]} args command line arguments
 * @param {string} installedVersion version of Playwright to use without the version flag
 * @returns {{playwrightVersion: string, withDeps: boolean, repeatEach: number}} parsed arguments
 */
export function parseArguments(args, installedVersion) {
  // Throws on an unknown argument
  const {values} = parseArgs({
    args,
    options: {
      'playwright-version': {type: 'string', default: installedVersion},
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
 * Files of the installed package that import a private package, which no user can install
 *
 * @param {string} scratchDir folder the package is installed in
 * @param {string} packageName name of the package
 * @returns {string[]} failures
 */
export function bundleFailures(scratchDir, packageName) {
  const libDir = path.join(scratchDir, 'node_modules', packageName, 'lib');
  return fs.readdirSync(libDir, {recursive: true})
    .filter(file => /\.[jt]s$/.test(file) && /["']@test-metrics\//.test(fs.readFileSync(path.join(libDir, file), 'utf8')))
    .map(file => `lib/${file} of the installed package imports a private package`);
}

/**
 * @typedef {{message?: string}} ReportError
 * @typedef {{status: string, errors: ReportError[]}} ReportResult
 * @typedef {{projectName: string, annotations: Array<{type: string, description?: string}>, results: ReportResult[]}} ReportTest
 * @typedef {{title: string, specs?: Array<{title: string, tests: ReportTest[]}>, suites?: ReportSuite[]}} ReportSuite
 * @typedef {{errors: ReportError[], suites: ReportSuite[]}} Report the part of Playwright's JSON report that is judged
 * @typedef {{title: string, projectName: string, annotations: Array<{type: string, description?: string}>, outputDir: string, status: string, message: string}} Run one result of a test
 * @typedef {{failures: string[], counts: string[]}} Verdict what is wrong, and how many runs of each case ended as expected
 * @typedef {(run: {report: Report, output: string, repeatEach: number, scratchDir: string}) => Verdict} Judge says how the run of a suite ended
 */

/**
 * Every result in a suite and the suites in it
 *
 * @param {ReportSuite} suite suite of the report
 * @returns {Run[]} results in the order of the report
 */
export function runsOf({specs = [], suites = []}) {
  const runs = specs.flatMap(({title, tests}) => tests.flatMap(({projectName, annotations, results}) => results.map(({status, errors}) => ({
    title,
    projectName,
    annotations,
    outputDir: annotations.find(({type}) => type === 'outputDir')?.description ?? '',
    status,
    message: errors.map(error => error.message ?? '').join('\n'),
  }))));
  return [...runs, ...suites.flatMap(suite => runsOf(suite))];
}

/**
 * Judge a run of Playwright; one that reports nothing fails whatever the judge says, as a judge may only look for what is there
 *
 * @param {{scratchDir: string, output: string, repeatEach: number, judge: Judge}} run folder with the report, what Playwright printed, how often each test runs, and the judge
 * @returns {Verdict} the verdict of the judge and the failures of the run itself
 */
export function judgeReport({scratchDir, output, repeatEach, judge}) {
  const reportFile = path.join(scratchDir, 'results.json');
  if (!fs.existsSync(reportFile)) {
    return {failures: ['Playwright wrote no report'], counts: []};
  }

  const report = readJson(reportFile);
  const {failures, counts} = judge({
    report, output, repeatEach, scratchDir,
  });
  const hasResults = report.suites.some(suite => runsOf(suite).length > 0);
  return {failures: [...(hasResults ? [] : ['Playwright reported no test result']), ...failures], counts};
}

/**
 * @param {string} file path of a JSON file
 */
function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/**
 * @param {string} folder folder with an installed `@playwright/test`
 * @returns {string} its version
 */
function playwrightVersionIn(folder) {
  return readJson(path.join(folder, 'node_modules', '@playwright', 'test', 'package.json')).version;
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
 * @param {Suite} suite package to pack and the files of its tests
 * @param {{playwrightVersion: string, withDeps: boolean}} options version to install and whether to install system dependencies
 */
function prepare(scratchDir, {packageName, testFiles}, {playwrightVersion, withDeps}) {
  const packageDir = path.join(rootDir, 'packages', packageName);
  runIn(rootDir, 'pnpm', 'run', 'build');
  runIn(packageDir, 'pnpm', 'pack', '--pack-destination', scratchDir);
  const tarball = fs.readdirSync(scratchDir).find(file => file.endsWith('.tgz'));

  for (const file of testFiles) {
    fs.cpSync(path.join(packageDir, 'e2e', file), path.join(scratchDir, file), {recursive: true});
  }

  fs.writeFileSync(path.join(scratchDir, 'package.json'), JSON.stringify({name: `${packageName}-e2e`, private: true, type: 'module'}));
  runIn(scratchDir, 'npm', 'install', '--no-audit', '--no-fund', `./${tarball}`, `@playwright/test@${playwrightVersion}`);
  runIn(scratchDir, 'npx', '--no-install', 'playwright', 'install', ...(withDeps ? ['--with-deps'] : []), 'chromium');
}

/**
 * Run Playwright once and judge its report
 *
 * @param {string} scratchDir folder prepared by `prepare`
 * @param {number} repeatEach how often each test runs
 * @param {SuiteRun} run arguments, environment and judge of the run
 * @returns {string[]} failures
 */
function runPlaywright(scratchDir, repeatEach, {name, args = [], env = {}, judge}) {
  // Without a report of its own, a run would be judged by the one before
  fs.rmSync(path.join(scratchDir, 'results.json'), {force: true});
  const inherited = Object.fromEntries(Object.entries(process.env).filter(([variable]) => !ownVariables.has(variable)));
  const {stdout, stderr, error} = spawnSync('npx', ['--no-install', 'playwright', 'test', `--repeat-each=${repeatEach}`, ...args], {
    cwd: scratchDir, encoding: 'utf8', maxBuffer: maxOutput, env: {...inherited, ...env},
  });
  if (error !== undefined) {
    throw error;
  }

  // The exit code says nothing: a suite may have cases that have to fail, which always fail the run
  const output = `${stdout}${stderr}`;
  const {failures, counts} = judgeReport({
    scratchDir, output, repeatEach, judge,
  });
  if (failures.length > 0) {
    console.log(output);
  }

  const prefix = name === undefined ? '' : `${name}: `;
  console.log(counts.map(count => `${prefix}${count}`).join('\n'));
  return failures.map(failure => `${prefix}${failure}`);
}

/**
 * Run the tests as often as the suite asks for and judge each run. A failed run does not end the suite, so its verdict covers all of them.
 *
 * @param {string} scratchDir folder prepared by `prepare`
 * @param {number} repeatEach how often each test runs
 * @param {SuiteRun[]} runs runs of the suite
 * @returns {string[]} failures
 */
export function runTests(scratchDir, repeatEach, runs) {
  return runs.flatMap(run => runPlaywright(scratchDir, repeatEach, run));
}

/**
 * @param {Suite} suite suite to run
 * @param {string[]} args command line arguments
 */
function runSuite(suite, args) {
  const {packageName, judge, runs = [{judge}]} = suite;
  const {repeatEach, ...options} = parseArguments(args, playwrightVersionIn(path.join(rootDir, 'packages', packageName)));
  const scratchDir = fs.mkdtempSync(path.join(os.tmpdir(), `${packageName}-e2e-`));
  try {
    prepare(scratchDir, suite, options);
    const label = `against @playwright/test@${playwrightVersionIn(scratchDir)}`;
    console.log(`${packageName} e2e ${label}, ${repeatEach} run(s) per case`);
    const failures = [...bundleFailures(scratchDir, packageName), ...runTests(scratchDir, repeatEach, runs)];
    if (failures.length > 0) {
      throw new Error(`${packageName} e2e failed ${label}:\n${failures.map(failure => `- ${failure}`).join('\n')}`);
    }

    console.log(`${packageName} e2e passed ${label}`);
  } catch (error) {
    console.error(`Kept for a look: ${scratchDir}`);
    throw error;
  }

  fs.rmSync(scratchDir, {recursive: true, force: true});
}

/**
 * Run the e2e suite of a package as a command: prints why it failed and sets the exit code
 *
 * @param {Suite} suite suite to run
 * @param {string[]} args command line arguments
 */
// eslint-disable-next-line unicorn/prevent-abbreviations -- "e2e" is what the suites are called, its last "e" is no error or event
export function runPackedE2e(suite, args) {
  try {
    runSuite(suite, args);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
