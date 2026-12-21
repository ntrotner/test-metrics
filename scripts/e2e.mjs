#!/usr/bin/env node
/**
 * Runs the Playwright projects of `example/` against the packed reporter, as a user installs it.
 * Packs `packages/playwright-performance-reporter`, installs the tarball and `@playwright/test@<version>` into the
 * scratch folder `example/.e2e/playwright-<version>/`, runs the example configs there and fails on a
 * non-zero exit of Playwright or a report file that one of the configs declares but that was not written.
 * The declared JSON reports and history records are validated against the JSON Schemas installed from the tarball.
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
import {
  createRequire,
} from 'node:module';
import path from 'node:path';
import process from 'node:process';
import {
  fileURLToPath,
  pathToFileURL,
} from 'node:url';
import {
  Ajv2020,
} from 'ajv/dist/2020.js';

const rootDir = fileURLToPath(new URL('..', import.meta.url));
const exampleDir = path.join(rootDir, 'example');
const reporterDir = path.join(rootDir, 'packages', 'playwright-performance-reporter');
const schemasDir = path.join(reporterDir, 'schemas');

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
 * Options that name a written report file, with the presenter or Playwright reporter declared before them
 */
const reportFilePattern = /(?:nativePresenters\.(?<presenter>\w+)|\[\s*'(?<reporter>[\w-]+)')|(?<option>outputFile|visualReportOutputFile|jsonReportOutputFile):\s*'(?<file>[^']+)'/g;

/**
 * The history folder of the comparison presenter, as its option or as a constant of the same name
 */
const historyDirPattern = /historyDir(?::|\s*=)\s*'([^']+)'/g;

/**
 * Relative imports of a config, e.g. its shared reporter options
 */
const localImportPattern = /from\s+'(\.\/[^']+)'/g;

/**
 * Schema of each report a presenter or reporter declares by an option, `false` for a report without a JSON Schema
 */
const reportSchemas = {
  'jsonChunkPresenter outputFile': 'chunk.schema.json',
  'jsonAggregatePresenter outputFile': 'aggregate.schema.json',
  'timelineDataPresenter outputFile': 'timeline-data.schema.json',
  'statisticsPresenter outputFile': 'statistics-report.schema.json',
  'comparisonPresenter jsonReportOutputFile': 'comparison-report.schema.json',
  'comparisonPresenter historyDir': 'run-record.schema.json',
  'comparisonPresenter visualReportOutputFile': false,
  'chartPresenter outputFile': false,
  'markdownSummaryPresenter outputFile': false,
  'waterfallPresenter outputFile': false,
  'json outputFile': false,
};

/**
 * Validator of the schemas in strict mode, which knows the format version keyword of the schemas
 */
const ajv = new Ajv2020({strict: true, allErrors: true});
ajv.addKeyword('x-format-version');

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
 * Sources of a config and of the files it imports relatively
 *
 * @param {string} configPath path of the Playwright config
 * @returns {string[]} source texts
 */
function configSources(configPath) {
  const source = fs.readFileSync(configPath, 'utf8');
  const sources = [source];
  for (const [, specifier] of source.matchAll(localImportPattern)) {
    const imported = path.resolve(path.dirname(configPath), specifier.replace(/\.js$/, ''));
    const file = [imported, `${imported}.ts`].find(candidate => fs.existsSync(candidate) && fs.statSync(candidate).isFile());
    if (file) {
      sources.push(fs.readFileSync(file, 'utf8'));
    }
  }

  return sources;
}

/**
 * Report options of a source, each with the presenter or Playwright reporter named last before it
 *
 * @param {string} source text of a config or of a file it imports
 * @returns {{file: string, declarer: string | undefined, option: string}[]} declared reports
 */
function reportsOfSource(source) {
  const reports = [];
  let declarer;
  for (const {groups} of source.matchAll(reportFilePattern)) {
    if (groups.option === undefined) {
      declarer = groups.presenter ?? groups.reporter;
    } else {
      reports.push({file: groups.file, declarer, option: groups.option});
    }
  }

  for (const [, directory] of source.matchAll(historyDirPattern)) {
    reports.push({file: path.normalize(directory), declarer: 'comparisonPresenter', option: 'historyDir'});
  }

  return reports;
}

/**
 * Reports and history folders that a config declares, with the presenter or reporter and the option that declare them
 *
 * @param {string} configPath path of the Playwright config
 * @returns {{file: string, declarer: string | undefined, option: string}[]} declared reports, sorted by file
 */
export function declaredReports(configPath) {
  const reports = new Map(configSources(configPath).flatMap(source => reportsOfSource(source)).map(report => [JSON.stringify(report), report]));
  return [...reports.values()].toSorted((a, b) => a.file.localeCompare(b.file));
}

/**
 * Report files the presenters of a config write, read from the config and the files it imports relatively
 *
 * @param {string} configPath path of the Playwright config
 * @returns {string[]} sorted file names
 */
export function expectedReports(configPath) {
  return [...new Set(declaredReports(configPath).filter(({option}) => option !== 'historyDir').map(({file}) => file))];
}

/**
 * Schema of a report, decided by the presenter and the option that declared it, never by its file name
 *
 * @param {{declarer: string | undefined, option: string}} report declarer and option of the report
 * @returns {string | false | undefined} file name of the schema, `false` for a report without one, undefined for an unknown report
 */
export function schemaForReport({declarer, option}) {
  return reportSchemas[`${declarer} ${option}`];
}

/**
 * Failures of a document against a JSON Schema, one per invalid document with every error of Ajv
 *
 * @param {{report: string, schema: {$id: string}, document: unknown}} validation name of the report, the schema and the parsed document
 * @returns {string[]} failures
 */
export function validateReport({report, schema, document}) {
  const validate = ajv.getSchema(schema.$id) ?? ajv.compile(schema);
  if (validate(document)) {
    return [];
  }

  const errors = validate.errors.map(({instancePath, message}) => [instancePath, message].filter(Boolean).join(' '));
  return [`${report} does not match ${schema.$id}: ${errors.join('; ')}`];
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
 * The schemas as installed from the packed reporter, resolved through the exports of the installed package, and a
 * failure for each schema of the repository that the tarball lacks
 *
 * @param {string} scratchDir folder prepared by `prepareScratch`
 * @returns {{schemas: Map<string, {$id: string}>, failures: string[]}} schemas by file name, and failures
 */
function installedSchemas(scratchDir) {
  const {name} = JSON.parse(fs.readFileSync(path.join(reporterDir, 'package.json'), 'utf8'));
  const installedDir = path.join(scratchDir, 'node_modules', name);
  const requireFromScratch = createRequire(path.join(scratchDir, 'package.json'));
  const schemas = new Map();
  const failures = [];
  for (const file of fs.readdirSync(schemasDir)) {
    try {
      const resolved = requireFromScratch.resolve(`${name}/schemas/${file}`);
      if (!resolved.startsWith(installedDir + path.sep)) {
        throw new Error(`resolved to ${resolved} outside the installed package`);
      }

      schemas.set(file, JSON.parse(fs.readFileSync(resolved, 'utf8')));
    } catch (error) {
      failures.push(`the packed ${name} does not provide schemas/${file}: ${error instanceof Error ? error.message : error}`);
    }
  }

  return {schemas, failures};
}

/**
 * Files of a declared report: the report itself if it was written, or the records of a history folder
 *
 * @param {string} scratchDir folder prepared by `prepareScratch`
 * @param {{file: string, option: string}} report declared report
 * @returns {string[]} paths of the files
 */
function reportFiles(scratchDir, {file, option}) {
  const reportPath = path.join(scratchDir, file);
  if (option !== 'historyDir') {
    return fs.existsSync(reportPath) ? [reportPath] : [];
  }

  return fs.readdirSync(reportPath).filter(record => record.endsWith('.json')).map(record => path.join(reportPath, record));
}

/**
 * Failures of the declared reports of a config against the installed schemas; a report of an unknown presenter fails
 *
 * @param {string} scratchDir folder prepared by `prepareScratch`
 * @param {string} config file name of the config
 * @param {Map<string, {$id: string}>} schemas schemas by file name
 * @returns {string[]} failures
 */
function validateReports(scratchDir, config, schemas) {
  const failures = [];
  for (const report of declaredReports(path.join(scratchDir, config))) {
    const schemaFile = schemaForReport(report);
    if (schemaFile === undefined) {
      failures.push(`${config}: report ${report.file} of ${report.declarer} (${report.option}) has no known schema`);
      continue;
    }

    const schema = schemaFile === false ? undefined : schemas.get(schemaFile);
    // A schema missing from the tarball is already a failure of `installedSchemas`
    if (schema === undefined) {
      continue;
    }

    try {
      for (const file of reportFiles(scratchDir, report)) {
        const document = JSON.parse(fs.readFileSync(file, 'utf8'));
        failures.push(...validateReport({report: `${config}: ${path.relative(scratchDir, file)}`, schema, document}));
      }
    } catch (error) {
      failures.push(`${config}: report ${report.file} cannot be validated: ${error instanceof Error ? error.message : error}`);
    }
  }

  return failures;
}

/**
 * Run every config and collect what failed
 *
 * @param {string} scratchDir folder prepared by `prepareScratch`
 * @returns {string[]} failures
 */
function runConfigs(scratchDir) {
  const {schemas, failures} = installedSchemas(scratchDir);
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

    failures.push(...validateReports(scratchDir, config, schemas));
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
