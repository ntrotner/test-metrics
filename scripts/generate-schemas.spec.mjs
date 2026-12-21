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

  it('commits exactly the generated schema files', () => {
    assert.deepEqual(readdirSync(schemasDirectory).toSorted(), Object.keys(generated).toSorted());
  });

  it('commits schemas equal to a fresh generation', () => {
    for (const [fileName, schema] of Object.entries(generated)) {
      const committed = JSON.parse(readFileSync(path.join(schemasDirectory, fileName), 'utf8'));
      assert.deepEqual(committed, schema, `${fileName} is out of date, run pnpm run schemas`);
    }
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
});
