#!/usr/bin/env node
/**
 * Generates the JSON Schemas of the reporter's JSON outputs from their TypeScript types into
 * `packages/playwright-performance-reporter/schemas/`, where they are committed and published with the package.
 * `scripts/generate-schemas.spec.mjs` fails when a committed schema differs from a fresh generation.
 *
 * Usage: node scripts/generate-schemas.mjs (or pnpm run schemas)
 */
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import {
  fileURLToPath,
  pathToFileURL,
} from 'node:url';
import {
  createGenerator,
} from 'ts-json-schema-generator';

const rootDir = fileURLToPath(new URL('..', import.meta.url));

/**
 * Folder of the committed schemas inside the published package
 */
export const schemasDirectory = path.join(rootDir, 'packages', 'playwright-performance-reporter', 'schemas');

const dialect = 'https://json-schema.org/draft/2020-12/schema';
const idBase = 'https://unpkg.com/playwright-performance-reporter/schemas/';
const indentSize = 2;

const resultAccumulator = {path: 'packages/core/src/types/results.interfaces.ts', type: 'ResultAccumulator'};
const comparisonTypes = 'packages/presenters/src/comparison/comparison.interfaces.ts';

/**
 * Published schemas. A file without a version key in its documents carries `formatVersion`; a breaking change of such
 * a format adds a `<name>.v2.schema.json` instead of changing the existing file. The other documents state their
 * version themselves, `schemaVersion` or, in the run record and the state comparison report, `version`.
 */
const schemaFiles = [
  {
    name: 'chunk',
    source: resultAccumulator,
    isArray: true,
    formatVersion: 1,
    description: 'File of jsonChunkPresenter, format version 1: an array of chunks, each keyed by test name and then by test or step name',
  },
  {
    name: 'aggregate',
    source: resultAccumulator,
    isArray: false,
    formatVersion: 1,
    description: 'File of jsonAggregatePresenter, format version 1: the chunks merged into one object, keyed by test name and then by test or step name',
  },
  {
    name: 'timeline-data',
    source: {path: 'packages/presenters/src/timeline-data/timeline-data.interfaces.ts', type: 'TimelineDataPoint'},
    isArray: true,
    formatVersion: 1,
    description: 'File of timelineDataPresenter, format version 1: an array of data points, each with the numeric metrics of one measurement and the execution it belongs to',
  },
  {
    name: 'comparison-report',
    source: {path: comparisonTypes, type: 'ComparisonReport'},
    isArray: false,
    description: 'File of comparisonPresenter: the latest runs compared against the baseline of the history, versioned by schemaVersion',
  },
  {
    name: 'statistics-report',
    source: {path: 'packages/presenters/src/statistics/statistics.interfaces.ts', type: 'StatisticsReport'},
    isArray: false,
    description: 'File of statisticsPresenter: the statistics of every test and step across its executions, versioned by schemaVersion',
  },
  {
    name: 'run-record',
    source: {path: comparisonTypes, type: 'RunRecord'},
    isArray: false,
    description: 'Compact record of a run in the history folder of comparisonPresenter, versioned by version',
  },
  {
    name: 'state-comparison-report',
    source: {path: 'packages/presenters/src/state-comparison/state-comparison.interfaces.ts', type: 'StateComparisonReport'},
    isArray: false,
    description: 'JSON file of stateComparisonPresenter: the paths of the application state that differ from the baseline, versioned by version',
  },
];

/**
 * Definitions that the types state narrower than the written files: `Metric` says `string | number`, but observers such
 * as networkActivity and resourceTiming write arrays of details under their metric keys
 */
const definitionOverrides = {
  Metric: {
    type: 'object',
    description: 'Metrics of one observation by name: numbers and strings, and arrays or objects of details for observers such as networkActivity and resourceTiming',
  },
};

/**
 * Replaces a list of types with the equivalent `anyOf`, which Ajv accepts in strict mode without `allowUnionTypes`
 *
 * @param {Record<string, unknown>} schema object of a schema
 * @returns {Record<string, unknown>} the object, or a copy with the types as `anyOf`
 */
function withoutTypeList(schema) {
  if (!Array.isArray(schema.type)) {
    return schema;
  }

  if ('anyOf' in schema) {
    throw new Error(`Cannot turn the type list ${JSON.stringify(schema.type)} into anyOf, the schema has one already`);
  }

  const {type, ...rest} = schema;
  return {...rest, anyOf: type.map(entry => ({type: entry}))};
}

/**
 * Turns the draft-07 output of the generator into draft 2020-12, whose definitions live under `$defs`
 *
 * @param {unknown} value generated schema or part of it
 * @returns {unknown} copy with `definitions` renamed, every reference to them rewritten and no type lists
 */
function toDraft2020(value) {
  if (Array.isArray(value)) {
    return value.map(entry => toDraft2020(entry));
  }

  if (value === null || typeof value !== 'object') {
    return value;
  }

  return Object.fromEntries(Object.entries(withoutTypeList(value)).map(([key, entry]) => {
    if (key === '$ref' && typeof entry === 'string') {
      return [key, entry.replace('#/definitions/', '#/$defs/')];
    }

    return [key === 'definitions' ? '$defs' : key, toDraft2020(entry)];
  }));
}

/**
 * Copy with the keys of every object sorted, so the written files do not depend on the order of the generator
 *
 * @param {unknown} value schema or part of it
 * @returns {unknown} the same schema with sorted keys
 */
function sortKeys(value) {
  if (Array.isArray(value)) {
    return value.map(entry => sortKeys(entry));
  }

  if (value === null || typeof value !== 'object') {
    return value;
  }

  return Object.fromEntries(Object.keys(value).toSorted().map(key => [key, sortKeys(value[key])]));
}

/**
 * Generates the definitions of one root type
 *
 * @param {{path: string, type: string}} source file and exported type
 * @returns {Record<string, unknown>} draft 2020-12 definitions of the type and everything it references
 */
function generateDefinitions(source) {
  // The generator runs its own TypeScript 7, which leaves out the Node types the repository's TypeScript 6 includes.
  // Those only concern code next to the types, `pnpm run typecheck` checks the sources.
  const generator = createGenerator({
    path: path.join(rootDir, source.path),
    tsconfig: path.join(rootDir, 'tsconfig.json'),
    type: source.type,
    expose: 'export',
    topRef: true,
    jsDoc: 'extended',
    additionalProperties: true,
    skipTypeCheck: true,
  });
  const {$defs} = toDraft2020(generator.createSchema(source.type));
  const overrides = Object.entries(definitionOverrides).filter(([type]) => type in $defs);
  return {...$defs, ...Object.fromEntries(overrides)};
}

/**
 * Generates every published schema without writing it
 *
 * @returns {Record<string, Record<string, unknown>>} schema per file name, e.g. `chunk.schema.json`
 */
export function generateSchemas() {
  const definitionsByType = new Map();
  const schemas = {};
  for (const {name, source, isArray, formatVersion, description} of schemaFiles) {
    if (!definitionsByType.has(source.type)) {
      definitionsByType.set(source.type, generateDefinitions(source));
    }

    const reference = {$ref: `#/$defs/${source.type}`};
    const fileName = `${name}.schema.json`;
    schemas[fileName] = sortKeys({
      $schema: dialect,
      $id: `${idBase}${fileName}`,
      description,
      ...(formatVersion === undefined ? {} : {'x-format-version': formatVersion}),
      ...(isArray ? {type: 'array', items: reference} : reference),
      $defs: definitionsByType.get(source.type),
    });
  }

  return schemas;
}

function main() {
  fs.mkdirSync(schemasDirectory, {recursive: true});
  for (const [fileName, schema] of Object.entries(generateSchemas())) {
    fs.writeFileSync(path.join(schemasDirectory, fileName), `${JSON.stringify(schema, undefined, indentSize)}\n`);
    console.log(`Wrote ${path.relative(rootDir, path.join(schemasDirectory, fileName))}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
