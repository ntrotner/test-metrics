#!/usr/bin/env node
/**
 * Runs the Playwright projects of `example/` against the packed reporter, as a user installs it.
 * Packs `packages/playwright-performance-reporter`, installs the tarball and `@playwright/test@<version>` into the
 * scratch folder `example/.e2e/playwright-<version>/`, runs the example configs there and fails on a
 * non-zero exit of Playwright, a report file that one of the configs declares but that was not written, or a mark of
 * `expectedMarks` missing from its report.
 * The declared JSON reports and history records are validated against the JSON Schemas installed from the tarball.
 * The main config also has to write the event files of `eventLog`, each a JSON list of `{kind, text}` entries,
 * which together hold every kind.
 * A config of `expectedFailures` is the opposite: it passes only if its passing tests fail the run for the expected reason.
 * A config of `expectedOutputs` has to pass, print every expected message and none of the forbidden ones.
 * A config of `historyStoreRuns` runs twice with its local history removed in between, and its second comparison has
 * to find the first run as its baseline, restored by the history store.
 * The shard config runs once per shard and is merged by the command line of the packed reporter, see `checkMergedShards`.
 * The type declarations of the installed tarball have to export the names of `publicDeclarations`.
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
  'playwright.budget-unchecked.config.ts',
  'playwright.budget-partial.config.ts',
  'playwright.budget-clean.config.ts',
  'playwright.history-store.config.ts',
  'playwright.app-state.config.ts',
];

/**
 * Config of the sharded run, which runs once per shard and is merged by the command line of the packed reporter
 */
const shardConfig = 'playwright.shard.config.ts';

/**
 * Amount of shards of the sharded run
 */
const shardTotal = 2;

/**
 * Folder of the run records in the output of a shard, and file names of its outputs, as in the shard config
 */
const shardFiles = {
  historyFolder: 'performance-history-shard',
  aggregate: 'example-shard-aggregate.json',
  summary: 'example-shard-summary.md',
  results: 'example-shard-results.json',
};

/**
 * Start of a line logged by `Logger.error`, so that an annotation, which carries the same message, does not stand in
 * for the log line
 */
const loggedError = String.raw`^\[PerformanceLogger] \[[^\]]+] \[error] `;

/**
 * Configs whose run has to fail although their tests pass, with the output of every reason, the results of
 * Playwright's JSON reporter that tell it from a failing test, the content each named report file has to match and
 * the environment variables of the run.
 * The budget configs run with `GITHUB_ACTIONS=true`, so their violations and unchecked rules are annotated as well; on
 * GitHub Actions these annotations show on the run although the expected failure keeps the job green.
 */
export const expectedFailures = {
  'playwright.budget-failure.config.ts': {
    reasons: [
      // The static budget
      new RegExp(String.raw`${loggedError}Budget violation: metric "JSHeapUsedSize" = \d+ > 1 \(bytes\) \(test:`, 'm'),
      // The relative budget, against the committed baseline runs
      new RegExp(String.raw`${loggedError}Budget violation: metric "JSHeapUsedSize" = \d+ > [\d.]+ \(bytes\) `
        + String.raw`\(baseline [\d.]+ \+ 50% allowed, change \+[\d.]+%, median of 3 run\(s\) under "unthrottled"\)`, 'm'),
      // The annotation of the static budget
      /^::error title=Budget violation::Budget violation: metric "JSHeapUsedSize" = \d+ > 1 \(bytes\) \(test:/m,
      // The annotation of the relative budget, with its `%` escaped as `%25`
      /^::error title=Budget violation::Budget violation: metric "JSHeapUsedSize" = \d+ > [\d.]+ \(bytes\) \(baseline [\d.]+ \+ 50%25 allowed, change \+[\d.]+%25, median of 3 run\(s\)/m,
    ],
    results: 'example-budget-failure-results.json',
    reportContents: {
      'example-budget-failure-junit.xml': /<failure [^>]*type="BudgetViolation"/,
    },
    env: {GITHUB_ACTIONS: 'true'},
  },
  'playwright.budget-unchecked.config.ts': {
    reasons: [
      new RegExp(String.raw`${loggedError}Budget rule unchecked: metric "largestContentfulPaint" .*never measured`, 'm'),
      /^::error title=Budget not checked::Budget rule unchecked: metric "largestContentfulPaint" .*never measured/m,
    ],
    results: 'example-budget-unchecked-results.json',
    reportContents: {
      'example-budget-unchecked-summary.md': /largestContentfulPaint.*never measured/,
    },
    env: {GITHUB_ACTIONS: 'true'},
  },
};

/**
 * Configs whose run has to pass with a certain output: the patterns it has to match and the ones it must not match,
 * besides the results, the report contents and the environment variables as in `expectedFailures`.
 * Both set `onUnchecked: 'fail'`, so a rule wrongly called unchecked also fails the run.
 */
export const expectedOutputs = {
  'playwright.budget-partial.config.ts': {
    required: [/^::notice title=Budget not checked::.*exampleSeededMetric.* 1 of 2 execution/m],
    forbidden: [/Budget rule unchecked:/, /^::error /m],
    results: 'example-budget-partial-results.json',
    reportContents: {
      'example-budget-partial-summary.md': /^- partly unchecked: .*exampleSeededMetric.* 1 of 2 execution/m,
    },
    env: {GITHUB_ACTIONS: 'true'},
  },
  'playwright.budget-clean.config.ts': {
    // Only the relative rule is skipped, as the config has no `comparisonPresenter`
    required: [/^::notice title=Budget skipped::.*"JSHeapUsedSize" relative to the baseline has no baseline/m],
    forbidden: [/budget( rule)?( partly)? (un|not )checked/i],
    results: 'example-budget-clean-results.json',
    reportContents: {},
    env: {GITHUB_ACTIONS: 'true'},
  },
};

/**
 * Configs whose JSON report has to show a changed path, as their committed baseline holds a seeded difference
 */
export const expectedChanges = {
  'playwright.app-state.config.ts': {
    report: 'example-state-comparison.json',
    paths: ['features.newCheckout'],
  },
};

/**
 * Configs whose JSON aggregate has to hold the entry of a `captureState` mark their tests call
 */
export const expectedMarks = {
  'playwright.fixture-mode.config.ts': {report: 'example-fixture-mode.json', name: 'after-profile'},
};

/**
 * Configs whose JSON aggregate report has to hold a snapshot of the example's snapshot observer under a step
 */
export const expectedSnapshots = {
  'playwright.config.ts': {report: 'example-json-aggregate.json', step: 'Open profile', snapshot: 'pageSummary'},
};

/**
 * Configs whose report has to hold every listed metric with a number above 0 somewhere in its JSON
 */
export const expectedMetrics = {
  'playwright.config.ts': {
    file: 'example-json-aggregate.json',
    metrics: ['jsUnusedBytes', 'cssUnusedBytes'],
  },
};

/**
 * Configs whose aggregate report has to hold metrics that an observer emits only if its page code ran,
 * e.g. the store actions shim that has to be installed before the store of the page connects
 */
export const expectedMetricNames = {
  'playwright.config.ts': {
    report: 'example-json-aggregate.json',
    metrics: ['storeActions:count', 'storeActions:sequence', 'storeActions:payloadDigest'],
  },
};

/**
 * Config whose `eventLog` observer writes event files, and their folder relative to the config
 */
const eventLogConfig = 'playwright.config.ts';
const eventLogDir = 'event-logs';

/**
 * Kinds of an entry of an event file
 */
const eventLogKinds = new Set(['console', 'error', 'navigation', 'request']);

/**
 * Configs whose history store has to restore the first run for the second: the local history folder, the folder that
 * stands in for the remote store, and the comparison report of the second run
 */
const historyStoreRuns = {
  'playwright.history-store.config.ts': {
    historyDir: 'performance-history-store',
    remoteDir: 'performance-history-store-remote',
    report: 'example-history-store-comparison.json',
  },
};

/**
 * Names that the type declarations of the packed reporter have to export, as the bundler drops a type it can't follow
 */
const publicDeclarations = [
  'gitBranchHistoryStore',
  'HistoryStore',
  'HistoryStoreChange',
  'GitBranchHistoryStoreOptions',
];

/**
 * A declaration that exports its own name, e.g. `export declare function gitBranchHistoryStore(`
 */
const exportedDeclarationPattern = /^export\s+(?:declare\s+)?(?:function|const|let|class|enum|type|interface)\s+(\w+)/gm;

/**
 * A list of exported names, e.g. `export { type HistoryStore, PerformanceReporter as default }`
 */
const exportListPattern = /^export\s*{([^}]*)}/gm;

/**
 * Options that name a written report file, with the presenter or Playwright reporter declared before them
 */
const reportFilePattern = /(?:nativePresenters\.(?<presenter>\w+)|\[\s*'(?<reporter>[\w-]+)')|(?<option>outputFile|visualReportOutputFile|jsonReportOutputFile|\bfile):\s*'(?<file>[^']+)'/g;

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
  'stateComparisonPresenter outputFile': 'state-comparison-report.schema.json',
  'comparisonPresenter visualReportOutputFile': false,
  'chartPresenter outputFile': false,
  'markdownSummaryPresenter outputFile': false,
  'waterfallPresenter outputFile': false,
  'junitPresenter outputFile': false,
  'csvPresenter outputFile': false,
  'otlpPresenter file': false,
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
 * Failures of the JSON results of Playwright for a config whose tests all have to pass
 *
 * @param {string} config file name of the config
 * @param {PlaywrightResults | undefined} results parsed JSON results of Playwright
 * @returns {string[]} failures
 */
function resultFailures(config, results) {
  if (results?.stats === undefined) {
    return [`${config}: the JSON results of Playwright are missing`];
  }

  const {expected = 0, unexpected = 0} = results.stats;
  if (expected === 0 || unexpected > 0) {
    return [`${config}: ${unexpected} of ${expected + unexpected} test(s) failed, but every test has to pass`];
  }

  return [];
}

/**
 * Whether a value is a JSON object (not null, not an array), so its properties can be read
 *
 * @param {unknown} value parsed JSON
 * @returns {value is Record<string, unknown>} whether it is an object
 */
function isObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Whether parsed JSON has the shape of Playwright's JSON results, counts included
 *
 * @param {unknown} value parsed JSON
 * @returns {value is PlaywrightResults} whether its counts can be read
 */
export function isPlaywrightResults(value) {
  if (!isObject(value)) {
    return false;
  }

  const {stats} = value;
  return stats === undefined
    || (isObject(stats) && ['expected', 'unexpected'].every(count => stats[count] === undefined || typeof stats[count] === 'number'));
}

/**
 * @typedef {{status: number, output: string, results: PlaywrightResults | undefined, reports: Record<string, string | undefined>}} CapturedRun exit code, output and parsed JSON results of Playwright, and the content of the written reports
 */

/**
 * Failures of a captured run whose tests have to pass: a pattern its output misses, a failed test or a report that
 * does not match its pattern
 *
 * @param {string} config file name of the config
 * @param {{patterns: RegExp[], reportContents: Record<string, RegExp>}} expectation what the output and the reports have to match
 * @param {CapturedRun} captured exit code, output, results and reports of the run
 * @returns {string[]} failures
 */
function capturedRunFailures(config, {patterns, reportContents}, {output, results, reports}) {
  return [
    ...patterns.filter(pattern => !pattern.test(output)).map(pattern => `${config}: the output does not match ${pattern}`),
    ...resultFailures(config, results),
    ...Object.entries(reportContents)
      .filter(([report, pattern]) => !pattern.test(reports[report] ?? ''))
      .map(([report, pattern]) => `${config}: report ${report} does not match ${pattern}`),
  ];
}

/**
 * Failures of a config that has to fail: it passes only if Playwright exits non-zero, the output names every expected
 * reason, every test passed and each report of `reportContents` matches its pattern, so a failing test, a crash or a
 * skipped rule doesn't count as the expected failure
 *
 * @param {string} config file name of the config
 * @param {{reasons: RegExp[], reportContents: Record<string, RegExp>}} expectation entry of `expectedFailures`
 * @param {CapturedRun} captured exit code, output, results and reports of the run
 * @returns {string[]} failures
 */
export function checkExpectedFailure(config, {reasons, reportContents}, captured) {
  return [
    ...(captured.status === 0 ? [`${config}: Playwright exited with 0, but the run has to fail`] : []),
    ...capturedRunFailures(config, {patterns: reasons, reportContents}, captured),
  ];
}

/**
 * Failures of a config that has to pass with a certain output: it passes only if Playwright exits with 0, the output
 * matches every required and no forbidden pattern, every test passed and each report of `reportContents` matches its
 * pattern
 *
 * @param {string} config file name of the config
 * @param {{required: RegExp[], forbidden: RegExp[], reportContents: Record<string, RegExp>}} expectation entry of `expectedOutputs`
 * @param {CapturedRun} captured exit code, output, results and reports of the run
 * @returns {string[]} failures
 */
export function checkExpectedOutput(config, {required, forbidden, reportContents}, captured) {
  return [
    ...(captured.status === 0 ? [] : [`${config}: Playwright exited with ${captured.status}`]),
    ...capturedRunFailures(config, {patterns: required, reportContents}, captured),
    ...forbidden.filter(pattern => pattern.test(captured.output)).map(pattern => `${config}: the output must not match ${pattern}`),
  ];
}

/**
 * @typedef {{entries?: Record<string, {changed?: Record<string, unknown>}>}} StateComparisonReport report of the state comparison presenter
 */

/**
 * Whether parsed JSON has the shape of the state comparison report, as far as the changed paths go
 *
 * @param {unknown} value parsed JSON
 * @returns {value is StateComparisonReport} whether its changed paths can be read
 */
export function isStateComparisonReport(value) {
  if (!isObject(value)) {
    return false;
  }

  const {entries} = value;
  return entries === undefined
    || (isObject(entries) && Object.values(entries).every(entry => isObject(entry) && (entry.changed === undefined || isObject(entry.changed))));
}

/**
 * Failures of a config whose report has to show a change: every expected path is changed in at least one entry
 *
 * @param {string} config file name of the config
 * @param {{report: string, paths: string[]}} expectation entry of `expectedChanges`
 * @param {StateComparisonReport | undefined} report parsed JSON report, undefined if it is missing or invalid
 * @returns {string[]} failures
 */
export function checkExpectedChanges(config, {report: file, paths}, report) {
  const changedPaths = new Set(Object.values(report?.entries ?? {}).flatMap(entry => Object.keys(entry.changed ?? {})));
  return paths
    .filter(changedPath => !changedPaths.has(changedPath))
    .map(changedPath => `${config}: ${file} has no changed path ${changedPath}`);
}

/**
 * Failures of a JSON aggregate (test case id → step id → entry with a `name`) that has to hold the entry of a mark
 *
 * @param {string} config file name of the config
 * @param {{report: string, name: string}} expectation entry of `expectedMarks`
 * @param {string} reportJson content of the report file
 * @returns {string[]} failures
 */
export function checkMarkReported(config, {report, name}, reportJson) {
  let aggregate;
  try {
    aggregate = JSON.parse(reportJson);
  } catch {
    return [`${config}: ${report} is not valid JSON`];
  }

  const names = Object.values(aggregate ?? {}).flatMap(steps => Object.values(steps ?? {}).map(entry => entry?.name));
  return names.includes(name) ? [] : [`${config}: ${report} has no entry named "${name}"`];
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
 * @typedef {{title?: string, specs?: Array<{title?: string}>, suites?: PlaywrightSuite[]}} PlaywrightSuite suite of Playwright's JSON reporter
 */

/**
 * Titles of the tests of Playwright's JSON results, of nested suites as well
 *
 * @param {{suites?: PlaywrightSuite[]} | undefined} results parsed results
 * @returns {string[]} titles
 */
function testTitles(results) {
  const titles = [];
  const pending = [...(results?.suites ?? [])];
  for (const suite of pending) {
    titles.push(...(suite.specs ?? []).map(spec => spec.title ?? ''));
    pending.push(...(suite.suites ?? []));
  }

  return titles;
}

/**
 * Failures of the record of one shard: the shard has to reach the record, one-based and with the amount of shards as total
 *
 * @param {unknown} record parsed run record of the shard
 * @param {number} current one-based index of the shard
 * @param {number} total amount of shards
 * @returns {string[]} failures
 */
function shardRecordFailures(record, current, total) {
  const shard = record?.shard;
  if (shard === undefined) {
    return [`shards: the record of shard ${current} has no shard, so FullConfig.shard did not reach the reporter`];
  }

  const failures = record.version === 2 ? [] : [`shards: the record of shard ${current} has version ${record.version}, expected 2`];
  if (shard?.current !== current || shard?.total !== total) {
    failures.push(`shards: the record of shard ${current} has the shard ${JSON.stringify(shard)}, expected ${current}/${total}`);
  }

  return failures;
}

/**
 * Failures of the merged record: of this version, complete and without a shard
 *
 * @param {unknown} record parsed merged run record
 * @returns {string[]} failures
 */
function mergedRecordFailures(record) {
  const failures = record?.version === 2 ? [] : [`shards: the merged record has version ${record?.version}, expected 2`];
  if (record?.partial === true) {
    failures.push('shards: the merged record is marked partial');
  }

  return failures;
}

/**
 * Failures of the merge of a sharded run: every test of the shards is in the merged aggregate, each shard record carries its
 * shard, the merged record is complete, and the comparison against a history with only shard 1 excludes that incomplete group
 *
 * @param {{results: Array<{suites?: PlaywrightSuite[]} | undefined>, shardRecords: unknown[], mergedRecord: unknown, aggregate: unknown, comparison: unknown}} merge
 *   Playwright's JSON results and run record of each shard in shard order, the merged record, aggregate and comparison
 * @returns {string[]} failures
 */
export function checkMergedShards({results, shardRecords, mergedRecord, aggregate, comparison}) {
  const names = Object.values(aggregate ?? {}).map(steps => steps?.TEST_CASE_PARENT?.name ?? '');
  const failures = results.flatMap(result => testTitles(result))
    .filter(title => !names.some(name => name.endsWith(` > ${title}`)))
    .map(title => `shards: the merged aggregate misses the test "${title}"`);
  failures.push(
    ...shardRecords.flatMap((record, index) => shardRecordFailures(record, index + 1, shardRecords.length)),
    ...mergedRecordFailures(mergedRecord),
  );
  if (!(comparison?.excludedRuns ?? []).some(excludedRun => /^Shard group 1\/\d+ incomplete/.test(excludedRun.reason))) {
    failures.push('shards: the comparison does not exclude the incomplete shard group of the history');
  }

  return failures;
}

/**
 * Whether a parsed JSON value holds the key with a number above 0, at any depth
 *
 * @param {unknown} value parsed JSON
 * @param {string} key name of the metric
 * @returns {boolean} whether it was found
 */
function hasPositiveMetric(value, key) {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  if (!Array.isArray(value) && typeof value[key] === 'number' && value[key] > 0) {
    return true;
  }

  return Object.values(value).some(child => hasPositiveMetric(child, key));
}

/**
 * Failures of a report that misses a metric the example has to measure, so an observer that silently writes 0 or
 * nothing fails the suite
 *
 * @param {string} config file name of the config
 * @param {{file: string, metrics: string[]}} expectation entry of `expectedMetrics`
 * @param {unknown} document parsed JSON of the report
 * @returns {string[]} failures
 */
export function checkExpectedMetrics(config, {file, metrics}, document) {
  return metrics
    .filter(metric => !hasPositiveMetric(document, metric))
    .map(metric => `${config}: ${file} has no ${metric} above 0`);
}

/**
 * Failures of the metrics a config has to measure; none for a config without an expectation or a missing report,
 * as the check of the report files already names the missing file
 *
 * @param {string} config file name of the config
 * @param {unknown} document parsed JSON of the report of `expectedMetrics`, undefined if the file is missing
 * @returns {string[]} failures
 */
export function checkConfigMetrics(config, document) {
  const expectation = expectedMetrics[config];
  if (!expectation || document === undefined) {
    return [];
  }

  return checkExpectedMetrics(config, expectation, document);
}

/**
 * @typedef {{metric: Record<string, unknown>}} AggregateMeasurement one measurement of a test or step
 * @typedef {{startMetrics: AggregateMeasurement[], stopMetrics: AggregateMeasurement[], samplingMetrics: AggregateMeasurement[]}} AggregateEntity measurements of a test or step
 * @typedef {Record<string, Record<string, AggregateEntity>>} AggregateReport entities by test of the JSON aggregate presenter
 */

/**
 * Whether a value is an array of measurements that each hold a metric object
 *
 * @param {unknown} measurements start, stop or sampling measurements of a test or step
 * @returns {measurements is AggregateMeasurement[]} whether their metric names can be read
 */
function isMeasurements(measurements) {
  return Array.isArray(measurements) && measurements.every(measurement => isObject(measurement) && isObject(measurement.metric));
}

/**
 * Whether a value is a test or step of the aggregate report with its three lists of measurements
 *
 * @param {unknown} entity test or step of the aggregate report
 * @returns {entity is AggregateEntity} whether its measurements can be read
 */
function isEntity(entity) {
  return isObject(entity) && isMeasurements(entity.startMetrics) && isMeasurements(entity.stopMetrics) && isMeasurements(entity.samplingMetrics);
}

/**
 * Whether a parsed report has the shape of the JSON aggregate presenter: an object of tests, each an object of
 * tests and steps whose start, stop and sampling measurements are arrays of objects with a metric object
 *
 * @param {unknown} report parsed report
 * @returns {report is AggregateReport} whether its metrics can be read
 */
export function isAggregateReport(report) {
  return isObject(report) && Object.values(report).every(entities => isObject(entities) && Object.values(entities).every(entity => isEntity(entity)));
}

/**
 * Failures of a config whose aggregate report misses an expected metric in every start, stop and sampling
 * measurement of every test and step; a missing or invalid report misses every metric
 *
 * @param {string} config file name of the config
 * @param {{metrics: string[]}} expectation entry of `expectedMetricNames`
 * @param {unknown} aggregate parsed report of the JSON aggregate presenter, undefined if it is missing or invalid JSON
 * @returns {string[]} failures
 */
export function checkMetricNames(config, {metrics}, aggregate) {
  const found = new Set();
  const entities = isAggregateReport(aggregate) ? Object.values(aggregate).flatMap(steps => Object.values(steps)) : [];
  for (const {startMetrics, stopMetrics, samplingMetrics} of entities) {
    for (const {metric} of [...startMetrics, ...stopMetrics, ...samplingMetrics]) {
      for (const key of Object.keys(metric)) {
        found.add(key);
      }
    }
  }

  return metrics.filter(metric => !found.has(metric)).map(metric => `${config}: metric ${metric} is missing in the aggregate report`);
}

/**
 * Failures of the second run of a history store config: its comparison report has to name at least one baseline run,
 * which only the store can have restored, as the local history was removed before the run
 *
 * @param {string} config file name of the config
 * @param {string | undefined} report contents of the comparison report of the second run, undefined if it is missing
 * @returns {string[]} failures
 */
export function checkHistoryStoreRun(config, report) {
  if (report === undefined) {
    return [`${config}: the comparison report of the second run is missing`];
  }

  let parsed;
  try {
    parsed = JSON.parse(report);
  } catch {
    return [`${config}: the comparison report of the second run is not valid JSON`];
  }

  const status = parsed?.status;
  const baselineRuns = Array.isArray(parsed?.baselineRuns) ? parsed.baselineRuns.length : 0;
  if ((status === 'ok' || status === 'low-confidence') && baselineRuns > 0) {
    return [];
  }

  return [`${config}: the second run reports status ${status} with ${baselineRuns} baseline run(s), but the store has to restore the first run`];
}

/**
 * Failures of the type declarations of the packed reporter: every name has to be exported, either by its own
 * declaration or in an export list, as a name that is only declared can't be imported by a user
 *
 * @param {string} file path of the declarations, for the messages
 * @param {string | undefined} declarations contents of the declarations, undefined if they are missing
 * @param {string[]} names names that have to be exported
 * @returns {string[]} failures
 */
export function checkPublicDeclarations(file, declarations, names) {
  if (declarations === undefined) {
    return [`${file}: the declarations are missing`];
  }

  const exported = new Set([...declarations.matchAll(exportedDeclarationPattern)].map(([, name]) => name));
  for (const [, list] of declarations.matchAll(exportListPattern)) {
    for (const entry of list.split(',')) {
      const name = entry.trim().replace(/^type\s+/, '').split(/\s+as\s+/).at(-1);
      exported.add(name);
    }
  }

  return names.filter(name => !exported.has(name)).map(name => `${file}: does not export ${name}`);
}

/**
 * Environment variables of the run of a config: those of its expectation over the given ones, which are left
 * as they are for any other config
 *
 * @param {{env?: Record<string, string>} | undefined} expectation entry of `expectedFailures` or `expectedOutputs`, if the config has one
 * @param {NodeJS.ProcessEnv} environment environment variables of the suite
 * @returns {NodeJS.ProcessEnv} environment variables of the run
 */
export function runEnvironment(expectation, environment) {
  return {...environment, ...expectation?.env};
}

/**
 * Whether a parsed event file is a list of `{kind, text}` entries
 *
 * @param {unknown} entries parsed content of the file
 */
function isEventLogEntryList(entries) {
  return Array.isArray(entries) && entries.every(entry => isObject(entry)
    && eventLogKinds.has(entry.kind) && typeof entry.text === 'string');
}

/**
 * Failures of the event files of `eventLog`: the folder needs at least one `step*.json`, each has to parse as a
 * list of `{kind, text}` entries, and together they have to hold every kind, as a step of the example produces all
 * four. Their order is not checked, as the order across kinds is best effort.
 *
 * @param {string} directory folder of the event files
 * @returns {string[]} failures
 */
export function checkEventLogs(directory) {
  const files = fs.existsSync(directory)
    ? fs.readdirSync(directory).filter(file => file.startsWith('step') && file.endsWith('.json')).toSorted((a, b) => a.localeCompare(b))
    : [];
  if (files.length === 0) {
    return [`event log: no step*.json in ${directory}`];
  }

  const failures = [];
  const writtenKinds = new Set();
  for (const file of files) {
    const entries = readJson(path.join(directory, file));
    if (isEventLogEntryList(entries)) {
      for (const {kind} of entries) {
        writtenKinds.add(kind);
      }
    } else {
      failures.push(`event log: ${file} is not a JSON list of {kind, text} entries`);
    }
  }

  const missingKinds = [...eventLogKinds].filter(kind => !writtenKinds.has(kind));
  if (missingKinds.length > 0) {
    failures.push(`event log: no entry of the kind(s) ${missingKinds.join(', ')} in any step file`);
  }

  return failures;
}

/**
 * Run a command with the output of the terminal, its exit code
 *
 * @param {string} command executable
 * @param {string[]} args arguments
 * @param {string} cwd working directory
 * @param {NodeJS.ProcessEnv} [environment] environment variables of the command
 */
function run(command, args, cwd, environment = process.env) {
  console.log(`\n$ ${command} ${args.join(' ')}  (in ${path.relative(rootDir, cwd) || '.'})`);
  return spawnSync(command, args, {cwd, stdio: 'inherit', env: environment}).status ?? 1;
}

/**
 * Run a command like `run`, and return its standard output as well
 *
 * @param {string} command executable
 * @param {string[]} args arguments
 * @param {string} cwd working directory
 * @param {NodeJS.ProcessEnv} env environment variables of the command
 * @returns {{status: number, output: string}} exit code and standard output
 */
function runAndCapture(command, args, cwd, env) {
  console.log(`\n$ ${command} ${args.join(' ')}  (in ${path.relative(rootDir, cwd) || '.'})`);
  const {status, stdout} = spawnSync(command, args, {
    cwd,
    env,
    stdio: ['inherit', 'pipe', 'inherit'],
    encoding: 'utf8',
  });
  process.stdout.write(stdout ?? '');
  return {status: status ?? 1, output: stdout ?? ''};
}

/**
 * Parsed JSON file, e.g. the results of Playwright's JSON reporter, or undefined if the file is missing or invalid
 *
 * @param {string} file path of the file
 * @returns {unknown} parsed content
 */
function readJson(file) {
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
 * Contents of a file, or undefined if it is missing
 *
 * @param {string} file path of the file
 * @returns {string | undefined} contents
 */
function readOptional(file) {
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : undefined;
}

/**
 * Run a history store config twice from an empty remote, with the local history and the report removed before each run
 *
 * @param {string} config file name of the config
 * @param {{historyDir: string, remoteDir: string, report: string}} expectation entry of `historyStoreRuns`
 * @param {string[]} args arguments of `npx`
 * @param {string} scratchDir folder prepared by `prepareScratch`
 * @returns {string[]} failures
 */
function runHistoryStoreConfig(config, {historyDir, remoteDir, report}, args, scratchDir) {
  fs.rmSync(path.join(scratchDir, remoteDir), {recursive: true, force: true});
  for (const attempt of ['first', 'second']) {
    fs.rmSync(path.join(scratchDir, historyDir), {recursive: true, force: true});
    fs.rmSync(path.join(scratchDir, report), {force: true});
    const status = run('npx', args, scratchDir);
    if (status !== 0) {
      return [`${config}: the ${attempt} run exited with ${status}`];
    }
  }

  return checkHistoryStoreRun(config, readOptional(path.join(scratchDir, report)));
}

/**
 * Run a config of `expectedFailures` or `expectedOutputs` and read what its check needs
 *
 * @param {{results: string, reportContents: Record<string, RegExp>, env?: Record<string, string>}} expectation entry of the config
 * @param {string[]} args arguments of npx
 * @param {string} scratchDir folder prepared by `prepareScratch`
 * @returns {CapturedRun} captured run
 */
function captureRun(expectation, args, scratchDir) {
  const {status, output} = runAndCapture('npx', args, scratchDir, runEnvironment(expectation, process.env));
  const parsed = readJson(path.join(scratchDir, expectation.results));
  const results = isPlaywrightResults(parsed) ? parsed : undefined;
  const reports = Object.fromEntries(Object.keys(expectation.reportContents).map(report => [report, readOptional(path.join(scratchDir, report))]));
  return {
    status, output, results, reports,
  };
}

/**
 * Run a config whose tests have to pass, or the history store, expected failure or expected output run of the config
 *
 * @param {string} config file name of the config
 * @param {string} scratchDir folder prepared by `prepareScratch`
 * @returns {string[]} failures
 */
function runConfig(config, scratchDir) {
  const args = ['--no-install', 'playwright', 'test', '--config', config];
  const historyStoreRun = historyStoreRuns[config];
  if (historyStoreRun) {
    return runHistoryStoreConfig(config, historyStoreRun, args, scratchDir);
  }

  const expectedFailure = expectedFailures[config];
  if (expectedFailure) {
    return checkExpectedFailure(config, expectedFailure, captureRun(expectedFailure, args, scratchDir));
  }

  const expectedOutput = expectedOutputs[config];
  if (expectedOutput) {
    return checkExpectedOutput(config, expectedOutput, captureRun(expectedOutput, args, scratchDir));
  }

  const status = run('npx', args, scratchDir);
  return status === 0 ? [] : [`${config}: Playwright exited with ${status}`];
}

/**
 * Failures of the mark a config has to report; none for a config without an expectation or a missing report, as the
 * check of the report files already names the missing file
 *
 * @param {string} config file name of the config
 * @param {string} scratchDir folder prepared by `prepareScratch`
 * @returns {string[]} failures
 */
function checkConfigMark(config, scratchDir) {
  const expectation = expectedMarks[config];
  const report = expectation && readOptional(path.join(scratchDir, expectation.report));
  return report === undefined ? [] : checkMarkReported(config, expectation, report);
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
    return checkSnapshots(config, expectation, readOptional(path.join(scratchDir, expectation.report)));
  }

  return reports
    .filter(report => report.endsWith('.json'))
    .flatMap(report => checkNoSnapshots(config, report, readOptional(path.join(scratchDir, report))));
}

/**
 * Failures of the changes a config has to report; none for a config without an expectation. A missing or invalid report
 * misses every expected change
 *
 * @param {string} config file name of the config
 * @param {string} scratchDir folder prepared by `prepareScratch`
 * @returns {string[]} failures
 */
function checkConfigChanges(config, scratchDir) {
  const expectation = expectedChanges[config];
  if (!expectation) {
    return [];
  }

  const parsed = readJson(path.join(scratchDir, expectation.report));
  return checkExpectedChanges(config, expectation, isStateComparisonReport(parsed) ? parsed : undefined);
}

/**
 * Failures of the metric names a config has to report; none for a config without an expectation or a missing report, as
 * the check of the report files already names the missing file
 *
 * @param {string} config file name of the config
 * @param {string} scratchDir folder prepared by `prepareScratch`
 * @returns {string[]} failures
 */
function checkConfigMetricNames(config, scratchDir) {
  const expectation = expectedMetricNames[config];
  const report = expectation && path.join(scratchDir, expectation.report);
  return report && fs.existsSync(report) ? checkMetricNames(config, expectation, readJson(report)) : [];
}

/**
 * Failures of the reports of a run: a declared report that was not written, a metric of `expectedMetrics` or a mark
 * of `expectedMarks` its report misses, or an event file the main config did not write as expected
 *
 * @param {string} config file name of the config
 * @param {string[]} reports report files the config declares
 * @param {string} scratchDir folder prepared by `prepareScratch`
 * @returns {string[]} failures
 */
function checkWrittenReports(config, reports, scratchDir) {
  const failures = reports
    .filter(report => !fs.existsSync(path.join(scratchDir, report)))
    .map(missing => `${config}: report ${missing} was not written`);

  const metricsFile = expectedMetrics[config] && path.join(scratchDir, expectedMetrics[config].file);
  const document = metricsFile && fs.existsSync(metricsFile) ? JSON.parse(fs.readFileSync(metricsFile, 'utf8')) : undefined;
  return [
    ...failures,
    ...checkConfigMetrics(config, document),
    ...checkConfigMetricNames(config, scratchDir),
    ...checkConfigMark(config, scratchDir),
    ...checkConfigChanges(config, scratchDir),
    ...checkSnapshotReports(config, scratchDir, reports),
    ...(config === eventLogConfig ? checkEventLogs(path.join(scratchDir, eventLogDir)) : []),
  ];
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
 * Failures of the aggregates of the shards and of the merge, its comparison report and the records of its history
 * against the installed schemas
 *
 * @param {string} shardsDir folder of the outputs of the shards and of the merge
 * @param {Map<string, {$id: string}>} schemas schemas by file name
 * @returns {string[]} failures
 */
function validateShardReports(shardsDir, schemas) {
  const aggregates = fs.readdirSync(shardsDir).map(folder => path.join(folder, shardFiles.aggregate)).filter(file => fs.existsSync(path.join(shardsDir, file)));
  const records = fs.readdirSync(path.join(shardsDir, 'history')).map(file => path.join('history', file));
  const reports = [
    ...aggregates.map(file => ({file, schemaFile: 'aggregate.schema.json'})),
    ...records.map(file => ({file, schemaFile: 'run-record.schema.json'})),
    {file: path.join('merged', 'performance-comparison.json'), schemaFile: 'comparison-report.schema.json'},
  ];
  return reports.flatMap(({file, schemaFile}) => {
    const schema = schemas.get(schemaFile);
    return schema === undefined ? [] : validateReport({report: `shards: ${file}`, schema, document: readJson(path.join(shardsDir, file))});
  });
}

/**
 * Run every config and collect what failed
 *
 * @param {string} scratchDir folder prepared by `prepareScratch`
 * @param {Map<string, {$id: string}>} schemas schemas by file name
 * @returns {string[]} failures
 */
function runConfigs(scratchDir, schemas) {
  const failures = [];
  for (const config of configs) {
    const reports = expectedReports(path.join(scratchDir, config));
    for (const report of reports) {
      fs.rmSync(path.join(scratchDir, report), {force: true});
    }

    failures.push(
      ...runConfig(config, scratchDir),
      ...checkWrittenReports(config, reports, scratchDir),
      ...validateReports(scratchDir, config, schemas),
    );
  }

  return failures;
}

/**
 * Newest run record in a history folder, undefined if there is none
 *
 * @param {string} folder history folder
 * @returns {string | undefined} path of the record
 */
function newestRecord(folder) {
  const files = fs.existsSync(folder) ? fs.readdirSync(folder).filter(file => file.endsWith('.json')).toSorted() : [];
  return files.length === 0 ? undefined : path.join(folder, files.at(-1));
}

/**
 * Run the shard config once per shard, each into its own output folder as on its own CI machine
 *
 * @param {string} scratchDir folder prepared by `prepareScratch`
 * @param {string} shardsDir folder of the outputs of the shards
 * @returns {{dirs: string[], failures: string[]}} output folder of each shard and failures
 */
function runShards(scratchDir, shardsDir) {
  const ciRunId = `e2e-${Date.now()}`;
  const dirs = Array.from({length: shardTotal}, (_, index) => path.join(shardsDir, `shard-${index + 1}`));
  const failures = dirs.flatMap((dir, index) => {
    const args = ['--no-install', 'playwright', 'test', '--config', shardConfig, `--shard=${index + 1}/${shardTotal}`];
    const status = run('npx', args, scratchDir, {...process.env, SHARD_OUTPUT_DIR: dir, SHARD_RUN_ID: ciRunId});
    return status === 0 ? [] : [`${shardConfig} --shard=${index + 1}/${shardTotal}: Playwright exited with ${status}`];
  });
  return {dirs, failures};
}

/**
 * Run both shards, merge them with the command line of the packed reporter against a history with only the record of
 * shard 1, and check that every test, the shard of each record and the incomplete group of that history reach the merge
 *
 * @param {string} scratchDir folder prepared by `prepareScratch`
 * @param {Map<string, {$id: string}>} schemas schemas by file name
 * @returns {string[]} failures
 */
function runShardConfig(scratchDir, schemas) {
  const shardsDir = path.join(scratchDir, 'shard-output');
  fs.rmSync(shardsDir, {recursive: true, force: true});
  const {dirs, failures} = runShards(scratchDir, shardsDir);
  if (failures.length > 0) {
    return failures;
  }

  const shardRecords = dirs.map(dir => newestRecord(path.join(dir, shardFiles.historyFolder)));
  const unrecorded = shardRecords.flatMap((record, index) => record === undefined ? [`shards: shard ${index + 1} wrote no run record`] : []);
  if (unrecorded.length > 0) {
    return unrecorded;
  }

  const historyDir = path.join(shardsDir, 'history');
  const outDir = path.join(shardsDir, 'merged');
  fs.mkdirSync(historyDir, {recursive: true});
  fs.copyFileSync(shardRecords[0], path.join(historyDir, path.basename(shardRecords[0])));
  const flags = {
    '--history-folder': shardFiles.historyFolder,
    '--aggregate-file': shardFiles.aggregate,
    '--summary-file': shardFiles.summary,
    '--out': outDir,
    '--history': historyDir,
  };
  const cli = path.join(scratchDir, 'node_modules', '.bin', 'playwright-performance-reporter');
  const status = run(cli, ['merge', ...dirs, ...Object.entries(flags).flat()], scratchDir);
  if (status !== 0) {
    return [`shards: the merge exited with ${status}`];
  }

  const mergeFailures = checkMergedShards({
    results: dirs.map(dir => readJson(path.join(dir, shardFiles.results))),
    shardRecords: shardRecords.map(record => readJson(record)),
    mergedRecord: readJson(path.join(historyDir, fs.readdirSync(historyDir).find(file => file.includes(`-shards-${shardTotal}`)) ?? 'missing')),
    aggregate: readJson(path.join(outDir, shardFiles.aggregate)),
    comparison: readJson(path.join(outDir, 'performance-comparison.json')),
  });
  return [...mergeFailures, ...validateShardReports(shardsDir, schemas)];
}

function main(args) {
  const {playwrightVersion, withDeps} = parseArguments(args);
  const version = resolvePlaywrightVersion(playwrightVersion);
  console.log(`E2e suite against @playwright/test@${version}`);
  const scratchDir = prepareScratch(version, withDeps);
  const {schemas, failures: missingSchemas} = installedSchemas(scratchDir);
  const declarationsFile = path.join(scratchDir, 'node_modules', 'playwright-performance-reporter', 'lib', 'index.d.ts');
  const failures = [
    ...checkPublicDeclarations(path.relative(rootDir, declarationsFile), readOptional(declarationsFile), publicDeclarations),
    ...missingSchemas,
    ...runConfigs(scratchDir, schemas),
    ...runShardConfig(scratchDir, schemas),
  ];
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
