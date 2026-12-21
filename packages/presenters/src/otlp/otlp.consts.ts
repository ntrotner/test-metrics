import {
  type MetricUnit,
} from '@test-metrics/core';

/**
 * UCUM unit of every metric unit, as OTLP expects it
 */
export const ucumUnits = {
  bytes: 'By',
  ms: 'ms',
  s: 's',
  count: '1',
  score: '1',
} as const satisfies Record<MetricUnit, string>;

/**
 * Service name of the resource, unless the run metadata or the options replace it
 */
export const defaultServiceName = 'playwright-performance-reporter';

/**
 * Name of the instrumentation scope of every metric
 */
export const scopeName = 'playwright-performance-reporter';

/**
 * Keys of the attributes that identify the test or step of a data point
 */
export const attributeKeys = {
  serviceName: 'service.name',
  testName: 'test.name',
  testCaseId: 'test.case.id',
  stepId: 'test.step.id',
  stepName: 'test.step.name',
  repeatEachIndex: 'repeatEachIndex',
} as const;

/**
 * Milliseconds to wait for the collector before the export fails
 */
export const defaultTimeoutMs = 10_000;

/**
 * Path of the metrics service of an OTLP/HTTP collector
 */
export const metricsPath = '/v1/metrics';

/**
 * Nanoseconds in a millisecond, the unit of OTLP timestamps
 */
export const nanosecondsPerMillisecond = 1_000_000n;
