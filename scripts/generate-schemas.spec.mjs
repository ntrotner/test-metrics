import assert from 'node:assert/strict';
import {
  readdirSync,
  readFileSync,
} from 'node:fs';
import path from 'node:path';
import {
  before,
  describe,
  it,
} from 'node:test';
import {
  Ajv2020,
} from 'ajv/dist/2020.js';
import {
  generateSchemas,
  schemasDirectory,
} from './generate-schemas.mjs';

// The generator compiles the type sources, which takes a few seconds
const generationTimeout = 60_000;

/**
 * Every value of a schema, nested objects and arrays included
 *
 * @param {unknown} value schema or part of it
 * @returns {unknown[]} the value and everything below it
 */
function walk(value) {
  if (Array.isArray(value)) {
    return [value, ...value.flatMap(entry => walk(entry))];
  }

  if (value !== null && typeof value === 'object') {
    return [value, ...Object.values(value).flatMap(entry => walk(entry))];
  }

  return [value];
}

/**
 * Validator of draft 2020-12 in strict mode, which knows the format version keyword of the schemas
 */
function createValidator() {
  const ajv = new Ajv2020({strict: true, allErrors: true});
  ajv.addKeyword('x-format-version');
  return ajv;
}

const chunk = {
  'test > step': {
    'test > step': {
      name: 'test > step',
      startMeasurement: 1,
      endMeasurement: 2,
      startMetrics: [{metric: {JSHeapUsedSize: 1, myCustomMetric: 'custom'}}],
      stopMetrics: [],
      samplingMetrics: [],
      futureField: true,
    },
  },
};

const publishedSchemas = [
  'aggregate.schema.json',
  'chunk.schema.json',
  'comparison-report.schema.json',
  'run-record.schema.json',
  'state-comparison-report.schema.json',
  'statistics-report.schema.json',
  'timeline-data.schema.json',
];

const manifest = JSON.parse(readFileSync(path.join(schemasDirectory, '..', 'package.json'), 'utf8'));

const runReference = {id: 'run-1', file: 'run-1.json', startedAt: '2026-01-01T00:00:00.000Z'};

const comparisonReport = {
  schemaVersion: 1,
  generatedAt: '2026-01-01T00:00:00.000Z',
  status: 'no-baseline',
  message: 'No baseline yet',
  recentRuns: [runReference],
  baselineRuns: [],
  excludedRuns: [],
  settings: {
    requiredMetrics: [],
    bandPercentile: 0.95,
    recentRuns: 1,
    baselineWindow: 10,
    relativeThreshold: 0.1,
    zScoreThreshold: 3,
    minBaselineRuns: 3,
  },
  steps: [],
  futureField: true,
};

const statisticsReport = {
  schemaVersion: 1,
  generatedAt: '2026-01-01T00:00:00.000Z',
  percentiles: [0.5],
  tests: [],
};

const runRecord = {
  version: 2,
  id: 'run-1',
  file: 'run-1.json',
  startedAt: 0,
  entities: {},
};

const timelinePoint = {
  labels: ['JSHeapUsedSize'],
  name: 'test',
  execution: 'test-id',
  timestamp: 0,
  values: [1],
};

describe('generate-schemas', () => {
  let generated;

  before(() => {
    generated = generateSchemas();
  }, {timeout: generationTimeout});

  it('generates the published schema files', () => {
    assert.deepEqual(Object.keys(generated).toSorted(), publishedSchemas);
  });

  it('commits exactly the generated schema files', () => {
    assert.deepEqual(readdirSync(schemasDirectory).toSorted(), Object.keys(generated).toSorted());
  });

  it('commits schemas equal to a fresh generation', () => {
    for (const [fileName, schema] of Object.entries(generated)) {
      const committed = JSON.parse(readFileSync(path.join(schemasDirectory, fileName), 'utf8'));
      assert.deepEqual(committed, schema, `${fileName} is out of date, run pnpm run schemas`);
    }
  });

  it('publishes the schemas folder through files', () => {
    assert.ok(manifest.files.includes('schemas/**/*'), 'files of the reporter package.json lacks schemas/**/*');
  });

  it('exports every schema file by its own entry', () => {
    const exported = Object.entries(manifest.exports).filter(([subpath]) => subpath.startsWith('./schemas/'));
    const expected = readdirSync(schemasDirectory).toSorted().map(fileName => [`./schemas/${fileName}`, `./schemas/${fileName}`]);
    assert.deepEqual(exported.toSorted(([left], [right]) => left.localeCompare(right)), expected);
  });

  it('states the draft 2020-12 dialect and a version-free $id', () => {
    for (const [fileName, schema] of Object.entries(generated)) {
      assert.equal(schema.$schema, 'https://json-schema.org/draft/2020-12/schema');
      assert.equal(schema.$id, `https://unpkg.com/playwright-performance-reporter/schemas/${fileName}`);
    }
  });

  it('keeps every object open', () => {
    for (const schema of Object.values(generated)) {
      const closed = walk(schema).filter(value => value !== null && typeof value === 'object' && value.additionalProperties === false);
      assert.deepEqual(closed, []);
    }
  });

  it('keeps the type of every property, which the generator loses for an Omit of an intersection', () => {
    for (const [fileName, schema] of Object.entries(generated)) {
      const untyped = walk(schema).filter(value => value?.type === 'object' && value.properties !== undefined && Object.keys(value.properties).length === 0);
      assert.deepEqual(untyped, [], `${fileName} holds objects without properties`);
    }
  });

  it('marks the chunk, the aggregate and the timeline data as format version 1', () => {
    const versions = ['chunk.schema.json', 'aggregate.schema.json', 'timeline-data.schema.json'].map(fileName => ({
      keyword: generated[fileName]['x-format-version'],
      described: generated[fileName].description.includes('format version 1'),
    }));
    assert.deepEqual(versions, [{keyword: 1, described: true}, {keyword: 1, described: true}, {keyword: 1, described: true}]);
  });

  it('accepts a chunk file with custom metric keys and unknown fields', () => {
    const validate = createValidator().compile(generated['chunk.schema.json']);
    assert.equal(validate([chunk, chunk]), true, JSON.stringify(validate.errors));
  });

  it('accepts metric details that observers write as arrays, like networkActivities and resourceTimings', () => {
    const validate = createValidator().compile(generated['aggregate.schema.json']);
    const step = chunk['test > step']['test > step'];
    const details = {...step, stopMetrics: [{metric: {totalNetworkRequests: 1, networkActivities: [{requestId: '1', url: 'https://example.com/', timestamp: 1}], resourceTimings: []}}]};
    assert.equal(validate({'test > step': {'test > step': details}}), true, JSON.stringify(validate.errors));
  });

  it('accepts an aggregate without the optional fields', () => {
    const validate = createValidator().compile(generated['aggregate.schema.json']);
    assert.equal(validate(chunk), true, JSON.stringify(validate.errors));
  });

  it('rejects a chunk file that is no array and a test without its name', () => {
    const validate = createValidator().compile(generated['chunk.schema.json']);
    const {name: _name, ...nameless} = chunk['test > step']['test > step'];
    assert.deepEqual([validate(chunk), validate([{test: {test: nameless}}])], [false, false]);
  });

  it('accepts a timeline data file with unknown fields', () => {
    const validate = createValidator().compile(generated['timeline-data.schema.json']);
    assert.equal(validate([timelinePoint, {...timelinePoint, futureField: true}]), true, JSON.stringify(validate.errors));
  });

  it('rejects a timeline data file that is no array and a point with a string number', () => {
    const validate = createValidator().compile(generated['timeline-data.schema.json']);
    assert.deepEqual([validate(timelinePoint), validate([{...timelinePoint, values: ['1']}])], [false, false]);
  });

  it('requires schemaVersion 1 in the comparison and the statistics report, version 2 in the run record and version 1 in the state comparison report', () => {
    const versions = [
      generated['comparison-report.schema.json'].$defs.ComparisonReport.properties.schemaVersion.const,
      generated['statistics-report.schema.json'].$defs.StatisticsReport.properties.schemaVersion.const,
      generated['run-record.schema.json'].$defs.RunRecord.properties.version.const,
      generated['state-comparison-report.schema.json'].$defs.StateComparisonReport.properties.version.const,
    ];
    assert.deepEqual(versions, [1, 1, 2, 1]);
  });

  it('marks no format version on the documents that carry their own version key', () => {
    const versions = ['comparison-report.schema.json', 'statistics-report.schema.json', 'run-record.schema.json', 'state-comparison-report.schema.json']
      .map(fileName => 'x-format-version' in generated[fileName]);
    assert.deepEqual(versions, [false, false, false, false]);
  });

  it('accepts a comparison report with unknown fields and rejects one without schemaVersion or with an unknown status', () => {
    const validate = createValidator().compile(generated['comparison-report.schema.json']);
    const {schemaVersion: _schemaVersion, ...unversioned} = comparisonReport;
    const results = [validate(comparisonReport), validate(unversioned), validate({...comparisonReport, status: 'failed'})];
    assert.deepEqual(results, [true, false, false]);
  });

  it('accepts a statistics report with percentile keys and rejects one with schemaVersion 2', () => {
    const validate = createValidator().compile(generated['statistics-report.schema.json']);
    const statistics = {
      count: 2, min: 1, max: 3, mean: 2, mad: 1, p50: 2,
    };
    const step = {
      name: 'test', occurrence: 0, executions: 2, metrics: {entityDuration: statistics},
    };
    const report = {
      ...statisticsReport, tests: [{
        name: 'test', executions: 2, test: step, steps: [step],
      }],
    };
    assert.deepEqual([validate(report), validate({...statisticsReport, schemaVersion: 2})], [true, false]);
  });

  it('accepts a version 2 run record, also of a shard or a partial merge, and rejects version 1', () => {
    const validate = createValidator().compile(generated['run-record.schema.json']);
    const results = [
      validate(runRecord),
      validate({...runRecord, shard: {current: 1, total: 2}}),
      validate({...runRecord, partial: true}),
      validate({...runRecord, version: 1}),
    ];
    assert.deepEqual(results, [true, true, true, false]);
  });
});
