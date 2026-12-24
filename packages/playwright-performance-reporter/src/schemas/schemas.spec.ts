/* eslint-disable @typescript-eslint/naming-convention -- the test data uses the CDP metric names and the result keys of the reporter */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';
import {
  Ajv2020,
  type SchemaObject,
} from 'ajv/dist/2020';
import {
  type ResultAccumulator,
} from '@test-metrics/core';
import {
  nativePresenters,
} from '@test-metrics/presenters';

const schemasDirectory = path.join(import.meta.dirname, '..', '..', 'schemas');

const isSchemaObject = (value: unknown): value is SchemaObject => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Validator of the committed schemas in strict mode, which knows the format version keyword of the schemas
 */
const createValidator = () => {
  const ajv = new Ajv2020({strict: true, allErrors: true});
  ajv.addKeyword('x-format-version');
  for (const file of fs.readdirSync(schemasDirectory)) {
    const schema: unknown = JSON.parse(fs.readFileSync(path.join(schemasDirectory, file), 'utf8'));
    if (!isSchemaObject(schema)) {
      throw new Error(`${file} is no schema object`);
    }

    ajv.addSchema(schema, file);
  }

  return ajv;
};

const ajv = createValidator();

/**
 * Validation result of a document against a committed schema, with the errors as `<path> <message>`
 */
const validate = (schema: string, document: unknown) => {
  const valid = ajv.validate(schema, document);
  return {valid, errors: (ajv.errors ?? []).map(error => `${error.instancePath} ${error.message ?? ''}`)};
};

const parseFile = (file: string): unknown => JSON.parse(fs.readFileSync(file, 'utf8'));

/**
 * The parsed report without its `schemaVersion`
 */
const withoutSchemaVersion = (report: unknown) => {
  if (!isSchemaObject(report)) {
    throw new Error('The report is no object');
  }

  return Object.fromEntries(Object.entries(report).filter(([key]) => key !== 'schemaVersion'));
};

const performance = (name: string, fields: Partial<Record<string, unknown>>) => ({
  name,
  startMetrics: [],
  stopMetrics: [],
  samplingMetrics: [],
  startMeasurement: 0,
  endMeasurement: 0,
  ...fields,
});

/**
 * Chunks as written by the reporter for one test with one step, with a custom metric next to the CDP ones
 */
const buildRun = (start: number): ResultAccumulator[] => {
  const stepEnd = start + 1000;
  const metric = (JSHeapUsedSize: number, TaskDuration: number) => [{
    id: 'page',
    metric: {
      JSHeapUsedSize, TaskDuration, ScriptDuration: TaskDuration / 2, totalNetworkRequests: 10, totalNetworkTransferSize: 1000, cpuProfileActiveTime: 20, Timestamp: start,
    },
  }];
  return [
    {case: {TEST_CASE_PARENT: performance('suite > test', {startMetrics: metric(100, 1), startMeasurement: start, startMeasurementOffset: 1})}},
    {case: {step: performance('open page', {startMetrics: metric(100, 1), startMeasurement: start + 10, startMeasurementOffset: 1})}},
    {
      case: {
        step: performance('open page', {
          startMeasurement: start + 10, endMeasurement: start + 500, endMeasurementOffset: 1, samplingMetrics: [{id: 'page', metric: {JSHeapUsedSize: 150}}],
        }),
      },
    },
    {
      case: {
        step: performance('open page', {
          stopMetrics: metric(200, 3), startMeasurement: stepEnd, endMeasurement: stepEnd, endMeasurementOffset: 1,
        }),
      },
    },
    {
      case: {
        TEST_CASE_PARENT: performance('suite > test', {
          stopMetrics: metric(200, 3), startMeasurement: stepEnd + 5, endMeasurement: stepEnd + 5, endMeasurementOffset: 1,
        }),
      },
    },
  ];
};

/**
 * The chunks of `buildRun` whose step ends with string signatures and a snapshot as well
 */
const signedRun = (start: number, sequence: string): ResultAccumulator[] => buildRun(start).map(chunk => {
  const step = chunk['case']?.['step'];
  if (step === undefined || step.stopMetrics.length === 0) {
    return chunk;
  }

  const signed = {id: 'page', metric: {'storeActions:sequence': sequence, eventLogSignature: sequence}, snapshots: {cart: {items: [1, null, 'a']}}};
  return {case: {step: {...step, stopMetrics: [...step.stopMetrics, signed]}}};
});

describe('JSON schemas', () => {
  let outputDir: string;

  beforeEach(() => {
    outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'schemas-'));
  });

  afterEach(() => {
    fs.rmSync(outputDir, {recursive: true, force: true});
  });

  /**
   * Writes the chunks through a presenter and returns the parsed file it wrote
   */
  const present = async (presenter: {write: (chunk: ResultAccumulator) => Promise<boolean>; close: () => Promise<boolean>}, file: string, chunks = buildRun(1000)) => {
    for (const chunk of chunks) {
      // eslint-disable-next-line no-await-in-loop -- presenters expect the chunks in order of measurement
      await presenter.write(chunk);
    }

    await presenter.close();
    return parseFile(path.join(outputDir, file));
  };

  it('should accept the chunks written by the json chunk presenter', async () => {
    const chunks = await present(new nativePresenters.jsonChunkPresenter({outputDir, outputFile: 'chunks.json'}), 'chunks.json');

    expect(validate('chunk.schema.json', chunks)).toStrictEqual({valid: true, errors: []});
  });

  it('should accept the aggregate written by the json aggregate presenter', async () => {
    const aggregate = await present(new nativePresenters.jsonAggregatePresenter({outputDir, outputFile: 'aggregate.json'}), 'aggregate.json');

    expect(validate('aggregate.schema.json', aggregate)).toStrictEqual({valid: true, errors: []});
  });

  it('should accept the points written by the timeline data presenter', async () => {
    const timeline = await present(new nativePresenters.timelineDataPresenter({outputDir, outputFile: 'timeline.json'}), 'timeline.json');

    expect(validate('timeline-data.schema.json', timeline)).toStrictEqual({valid: true, errors: []});
  });

  it('should accept the report written by the statistics presenter', async () => {
    const report = await present(new nativePresenters.statisticsPresenter({outputDir, outputFile: 'statistics.json'}), 'statistics.json');

    expect(validate('statistics-report.schema.json', report)).toStrictEqual({valid: true, errors: []});
  });

  it('should accept the report and the run records written by the comparison presenter', async () => {
    const historyDir = path.join(outputDir, 'history');
    // Own prefixes, as two runs within the same millisecond would share their file name
    await present(new nativePresenters.comparisonPresenter({historyDir, outputDir, runFilePrefix: 'first-run'}), 'performance-comparison.json', buildRun(1000));
    const report = await present(new nativePresenters.comparisonPresenter({historyDir, outputDir, runFilePrefix: 'second-run'}), 'performance-comparison.json', buildRun(5000));
    const records = fs.readdirSync(historyDir).toSorted().map(file => validate('run-record.schema.json', parseFile(path.join(historyDir, file))));

    expect(validate('comparison-report.schema.json', report)).toStrictEqual({valid: true, errors: []});
    expect(records).toStrictEqual([{valid: true, errors: []}, {valid: true, errors: []}]);
  });

  it('should accept the signatures and snapshots of the reports and run records', async () => {
    const historyDir = path.join(outputDir, 'history');
    const aggregate = await present(new nativePresenters.jsonAggregatePresenter({outputDir, outputFile: 'aggregate.json'}), 'aggregate.json', signedRun(1000, 'load'));
    await present(new nativePresenters.comparisonPresenter({historyDir, outputDir, runFilePrefix: 'first-run'}), 'performance-comparison.json', signedRun(1000, 'load'));
    const report = await present(new nativePresenters.comparisonPresenter({historyDir, outputDir, runFilePrefix: 'second-run'}), 'performance-comparison.json', signedRun(5000, 'save'));
    const [record] = fs.readdirSync(historyDir).toSorted().map(file => parseFile(path.join(historyDir, file)));

    expect([validate('aggregate.schema.json', aggregate), validate('comparison-report.schema.json', report), validate('run-record.schema.json', record)])
      .toStrictEqual(Array.from({length: 3}, () => ({valid: true, errors: []})));
    expect(report).toMatchObject({signatures: [{metric: 'storeActions:sequence', status: 'changed'}, {metric: 'eventLogSignature', status: 'changed'}]});
    expect(record).toMatchObject({entities: {'case|open page|0': {signatures: {eventLogSignature: 'load'}, snapshots: {page: {cart: {items: [1, null, 'a']}}}}}});
  });

  it('should accept the report written by the state comparison presenter', async () => {
    const stateRun = (beta: string): ResultAccumulator[] => [{case: {step: performance('open page', {stopMetrics: [{id: 'page', metric: {'appState:flags.beta': beta}}]})}}];
    const options = {baselineFile: path.join(outputDir, 'state-baseline.json'), outputDir, outputFile: 'state.json'};
    await present(new nativePresenters.stateComparisonPresenter(options), 'state.json', stateRun('false'));
    const report = await present(new nativePresenters.stateComparisonPresenter(options), 'state.json', stateRun('true'));

    expect(validate('state-comparison-report.schema.json', report)).toStrictEqual({valid: true, errors: []});
    expect(JSON.stringify(report)).toContain('"flags.beta":{"before":"false","after":"true"}');
  });

  it('should accept a chunk with the metrics of a custom observer', async () => {
    const custom = performance('open page', {stopMetrics: [{id: 'page', metric: {myCustomScore: 0.9, myCustomLabel: 'fast'}}], myCustomField: true});
    const chunks = await present(new nativePresenters.jsonChunkPresenter({outputDir, outputFile: 'chunks.json'}), 'chunks.json', [{case: {step: custom}}]);

    expect(validate('chunk.schema.json', chunks)).toStrictEqual({valid: true, errors: []});
  });

  it('should reject a chunk without the steps of a test and a step without its name', () => {
    const nameless = {
      startMetrics: [], stopMetrics: [], samplingMetrics: [], startMeasurement: 0, endMeasurement: 0,
    };

    expect(validate('chunk.schema.json', [{case: 'no steps'}, {case: {step: nameless}}])).toStrictEqual({
      valid: false,
      errors: ['/0/case must be object', '/1/case/step must have required property \'name\''],
    });
  });

  it('should reject a comparison report without its schema version', async () => {
    const report = await present(new nativePresenters.comparisonPresenter({historyDir: path.join(outputDir, 'history'), outputDir}), 'performance-comparison.json');

    expect(validate('comparison-report.schema.json', withoutSchemaVersion(report))).toStrictEqual({valid: false, errors: [' must have required property \'schemaVersion\'']});
  });

  it('should reject a run record of another version', () => {
    expect(validate('run-record.schema.json', {
      version: 1, id: 'run', file: 'run.json', startedAt: 0, entities: {},
    })).toStrictEqual({valid: false, errors: ['/version must be equal to constant']});
  });

  it('should reject a timeline point with a number written as a string', () => {
    expect(validate('timeline-data.schema.json', [{
      labels: ['JSHeapUsedSize'], name: 'test', execution: 'case', timestamp: 0, values: ['100'],
    }])).toStrictEqual({valid: false, errors: ['/0/values/0 must be number']});
  });
});
