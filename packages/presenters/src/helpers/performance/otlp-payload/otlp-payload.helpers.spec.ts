/* eslint-disable @typescript-eslint/naming-convention -- the test data uses metric names of the observers and OTLP attribute keys */
import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  type OtlpRow,
} from '../../../otlp/otlp.interfaces';
import {
  buildExportRequest,
} from './otlp-payload.helpers';

const testRow: OtlpRow = {
  caseId: 'case-1',
  stepId: 'TEST_CASE_PARENT',
  name: 'loads the page',
  isTest: true,
  start: 1_734_700_000_000,
  end: 1_734_700_000_123,
  values: {JSHeapUsedSize: 2048, totalBlockingTime: 12.5},
  pageMetrics: new Set(['JSHeapUsedSize', 'totalBlockingTime']),
  metadata: {commit: 'abc123', branch: 'main'},
  repeatEachIndex: 0,
};

const stepRow: OtlpRow = {
  caseId: 'case-1',
  stepId: 'step-1',
  name: 'open menu',
  isTest: false,
  start: 1_734_700_000_010,
  end: 1_734_700_000_100,
  values: {JSHeapUsedSize: 1024},
  pageMetrics: new Set(['JSHeapUsedSize']),
};

describe('buildExportRequest', () => {
  it('builds the golden request of a test and its step', () => {
    expect(buildExportRequest([testRow, stepRow], {})).toStrictEqual({
      resourceMetrics: [
        {
          resource: {
            attributes: [
              {key: 'service.name', value: {stringValue: 'playwright-performance-reporter'}},
              {key: 'commit', value: {stringValue: 'abc123'}},
              {key: 'branch', value: {stringValue: 'main'}},
            ],
          },
          scopeMetrics: [
            {
              scope: {name: 'playwright-performance-reporter'},
              metrics: [
                {
                  name: 'JSHeapUsedSize',
                  unit: 'By',
                  gauge: {
                    dataPoints: [
                      {
                        attributes: [
                          {key: 'test.name', value: {stringValue: 'loads the page'}},
                          {key: 'test.case.id', value: {stringValue: 'case-1'}},
                          {key: 'repeatEachIndex', value: {intValue: '0'}},
                        ],
                        timeUnixNano: '1734700000123000000',
                        asInt: '2048',
                      },
                      {
                        attributes: [
                          {key: 'test.name', value: {stringValue: 'loads the page'}},
                          {key: 'test.case.id', value: {stringValue: 'case-1'}},
                          {key: 'test.step.id', value: {stringValue: 'step-1'}},
                          {key: 'test.step.name', value: {stringValue: 'open menu'}},
                        ],
                        timeUnixNano: '1734700000100000000',
                        asInt: '1024',
                      },
                    ],
                  },
                },
                {
                  name: 'totalBlockingTime',
                  unit: 'ms',
                  gauge: {
                    dataPoints: [
                      {
                        attributes: [
                          {key: 'test.name', value: {stringValue: 'loads the page'}},
                          {key: 'test.case.id', value: {stringValue: 'case-1'}},
                          {key: 'repeatEachIndex', value: {intValue: '0'}},
                        ],
                        timeUnixNano: '1734700000123000000',
                        asDouble: 12.5,
                      },
                    ],
                  },
                },
              ],
            },
          ],
        },
      ],
    });
  });

  it('leaves out the test name of a step without its test', () => {
    const metrics = buildExportRequest([stepRow], {}).resourceMetrics[0]?.scopeMetrics[0]?.metrics;

    expect(metrics?.[0]?.gauge.dataPoints[0]?.attributes).toStrictEqual([
      {key: 'test.case.id', value: {stringValue: 'case-1'}},
      {key: 'test.step.id', value: {stringValue: 'step-1'}},
      {key: 'test.step.name', value: {stringValue: 'open menu'}},
    ]);
  });

  it('converts the end in epoch milliseconds to nanoseconds without losing precision', () => {
    const request = buildExportRequest([{...stepRow, end: 1_734_700_000_123}], {});

    expect(request.resourceMetrics[0]?.scopeMetrics[0]?.metrics[0]?.gauge.dataPoints[0]?.timeUnixNano).toBe('1734700000123000000');
  });

  it('maps every metric unit to UCUM', () => {
    const values = {
      JSHeapUsedSize: 1, totalBlockingTime: 1, TaskDuration: 1, lcpSize: 1, cumulativeLayoutShift: 0.1,
    };
    const metrics = buildExportRequest([{...testRow, values}], {}).resourceMetrics[0]?.scopeMetrics[0]?.metrics;

    expect(metrics?.map(({name, unit}) => [name, unit])).toStrictEqual([
      ['JSHeapUsedSize', 'By'],
      ['totalBlockingTime', 'ms'],
      ['TaskDuration', 's'],
      ['lcpSize', '1'],
      ['cumulativeLayoutShift', '1'],
    ]);
  });

  it('writes counts as integers and fractional bytes as doubles', () => {
    const values = {lcpSize: 40_000, JSHeapUsedSize: 10.5};
    const points = buildExportRequest([{...testRow, values}], {}).resourceMetrics[0]?.scopeMetrics[0]?.metrics
      .map(metric => metric.gauge.dataPoints[0]);

    expect(points).toMatchObject([{asInt: '40000'}, {asDouble: 10.5}]);
  });

  it('puts the repeats of a test into one metric with a point per repeat', () => {
    const repeat: OtlpRow = {
      ...testRow, caseId: 'case-2', repeatEachIndex: 1, values: {JSHeapUsedSize: 4096},
    };
    const metrics = buildExportRequest([{...testRow, values: {JSHeapUsedSize: 2048}}, repeat], {})
      .resourceMetrics[0]?.scopeMetrics[0]?.metrics;

    expect(metrics).toHaveLength(1);
    expect(metrics?.[0]?.gauge.dataPoints.map(point => point.attributes.at(-1))).toStrictEqual([
      {key: 'repeatEachIndex', value: {intValue: '0'}},
      {key: 'repeatEachIndex', value: {intValue: '1'}},
    ]);
  });

  it('exports only the allowed metrics and ignores unknown names', () => {
    const metrics = buildExportRequest([testRow], {metrics: ['totalBlockingTime', 'unknownMetric']})
      .resourceMetrics[0]?.scopeMetrics[0]?.metrics;

    expect(metrics?.map(metric => metric.name)).toStrictEqual(['totalBlockingTime']);
  });

  it('lets the run metadata replace the service name and the options replace both', () => {
    const metadata = {'service.name': 'from-metadata', commit: 'abc123', branch: 'main'};
    const request = buildExportRequest([stepRow, {...testRow, metadata}], {resourceAttributes: {commit: 'override', team: 'web'}});

    expect(request.resourceMetrics[0]?.resource.attributes).toStrictEqual([
      {key: 'service.name', value: {stringValue: 'from-metadata'}},
      {key: 'commit', value: {stringValue: 'override'}},
      {key: 'branch', value: {stringValue: 'main'}},
      {key: 'team', value: {stringValue: 'web'}},
    ]);
  });

  it('drops non-finite values and rows without an end', () => {
    const rows: OtlpRow[] = [
      {...testRow, values: {JSHeapUsedSize: Number.NaN, totalBlockingTime: Number.POSITIVE_INFINITY}},
      {...stepRow, end: 0},
      {...stepRow, stepId: 'step-2', end: Number.NaN},
    ];

    expect(buildExportRequest(rows, {}).resourceMetrics[0]?.scopeMetrics[0]?.metrics).toStrictEqual([]);
  });

  it('builds a valid request without metrics from no rows', () => {
    expect(buildExportRequest([], {})).toStrictEqual({
      resourceMetrics: [
        {
          resource: {attributes: [{key: 'service.name', value: {stringValue: 'playwright-performance-reporter'}}]},
          scopeMetrics: [{scope: {name: 'playwright-performance-reporter'}, metrics: []}],
        },
      ],
    });
  });

  it('writes no start time, no description and no snake_case keys', () => {
    const json = JSON.stringify(buildExportRequest([testRow, stepRow], {}));

    expect(json).not.toMatch(/startTimeUnixNano|description|"[a-z]+_[a-z_]+":/);
  });
});
