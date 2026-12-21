import {
  metricUnit,
} from '@test-metrics/core';
import {
  attributeKeys,
  defaultServiceName,
  nanosecondsPerMillisecond,
  scopeName,
  ucumUnits,
} from '../../../otlp/otlp.consts';
import {
  type OtlpBuildOptions,
  type OtlpExportMetricsServiceRequest,
  type OtlpKeyValue,
  type OtlpMetric,
  type OtlpNumberDataPoint,
  type OtlpRow,
} from '../../../otlp/otlp.interfaces';

/**
 * Convert a Unix timestamp in milliseconds to nanoseconds without losing precision
 *
 * @param ms Unix timestamp in milliseconds
 */
function msToNanoString(ms: number): string {
  return (BigInt(Math.round(ms)) * nanosecondsPerMillisecond).toString();
}

/**
 * Attribute with a string value
 *
 * @param key name under which the collector stores the value
 * @param value text stored as an OTLP string value
 */
function toAttribute(key: string, value: string): OtlpKeyValue {
  return {key, value: {stringValue: value}};
}

/**
 * Attributes that identify the test or step of a row
 *
 * @param row test or step
 * @param testNames name of the test per case id
 */
function rowAttributes(row: OtlpRow, testNames: Map<string, string>): OtlpKeyValue[] {
  const attributes: OtlpKeyValue[] = [];
  const testName = row.isTest ? row.name : testNames.get(row.caseId);
  if (testName !== undefined) {
    attributes.push(toAttribute(attributeKeys.testName, testName));
  }

  attributes.push(toAttribute(attributeKeys.testCaseId, row.caseId));
  if (!row.isTest) {
    attributes.push(toAttribute(attributeKeys.stepId, row.stepId), toAttribute(attributeKeys.stepName, row.name));
  }

  if (row.repeatEachIndex !== undefined) {
    attributes.push({key: attributeKeys.repeatEachIndex, value: {intValue: String(row.repeatEachIndex)}});
  }

  return attributes;
}

/**
 * Data point of a value, an integer for bytes and counts, a double otherwise
 *
 * @param value finite value of the metric
 * @param name name of the metric, which decides its unit
 * @param point attributes of the row and its end in nanoseconds
 */
function toDataPoint(value: number, name: string, point: Pick<OtlpNumberDataPoint, 'attributes' | 'timeUnixNano'>): OtlpNumberDataPoint {
  const unit = metricUnit(name);
  if ((unit === 'bytes' || unit === 'count') && Number.isSafeInteger(value)) {
    return {...point, asInt: String(value)};
  }

  return {...point, asDouble: value};
}

/**
 * Attributes of the resource: the service name, then the run metadata of the first row that has it, then the options
 *
 * @param rows tests and steps
 * @param options metrics to export and attributes of the resource
 */
function resourceAttributes(rows: OtlpRow[], options: OtlpBuildOptions): OtlpKeyValue[] {
  const metadata = rows.find(row => row.metadata !== undefined)?.metadata;
  const merged: Record<string, string> = {
    [attributeKeys.serviceName]: defaultServiceName,
    ...metadata,
    ...options.resourceAttributes,
  };

  return Object.entries(merged).map(([key, value]) => toAttribute(key, String(value)));
}

/**
 * Gauges of the rows, one per metric name with one data point per row that has a finite value
 *
 * @param rows tests and steps
 * @param allowed metrics to export, all if undefined
 */
function gauges(rows: OtlpRow[], allowed: Set<string> | undefined): OtlpMetric[] {
  const testNames = new Map(rows.filter(row => row.isTest).map(row => [row.caseId, row.name]));
  const metrics = new Map<string, OtlpMetric>();
  for (const row of rows) {
    if (!Number.isFinite(row.end) || row.end <= 0) {
      continue;
    }

    const attributes = rowAttributes(row, testNames);
    const timeUnixNano = msToNanoString(row.end);
    for (const [name, value] of Object.entries(row.values)) {
      if (!Number.isFinite(value) || (allowed && !allowed.has(name))) {
        continue;
      }

      const metric = metrics.get(name) ?? {name, unit: ucumUnits[metricUnit(name)], gauge: {dataPoints: []}};
      metric.gauge.dataPoints.push(toDataPoint(value, name, {attributes, timeUnixNano}));
      metrics.set(name, metric);
    }
  }

  return [...metrics.values()];
}

/**
 * Build the OTLP/HTTP JSON request of the final metrics of tests and steps
 *
 * @param rows tests and steps
 * @param options metrics to export and attributes of the resource
 */
export function buildExportRequest(rows: OtlpRow[], options: OtlpBuildOptions): OtlpExportMetricsServiceRequest {
  const allowed = options.metrics ? new Set(options.metrics) : undefined;

  return {
    resourceMetrics: [
      {
        resource: {attributes: resourceAttributes(rows, options)},
        scopeMetrics: [
          {
            scope: {name: scopeName},
            metrics: gauges(rows, allowed),
          },
        ],
      },
    ],
  };
}
