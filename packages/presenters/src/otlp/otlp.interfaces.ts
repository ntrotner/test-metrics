/**
 * Final measurements of a test or step, the input of the OTLP export
 */
export type OtlpRow = {
  caseId: string;
  stepId: string;
  name: string;
  isTest: boolean;

  /**
   * Unix timestamp in milliseconds of the earliest start
   */
  start: number;

  /**
   * Unix timestamp in milliseconds of the latest end, the time of the data points
   */
  end: number;

  /**
   * Latest stop value per metric, preferring pages over other targets
   */
  values: Record<string, number>;

  /**
   * Metrics whose value came from a page, which later values of other targets do not replace
   */
  pageMetrics: Set<string>;

  /**
   * Information about the run, recorded on the test
   */
  metadata?: Record<string, string>;

  /**
   * Index of the repeat with `repeatEach`, recorded on the test
   */
  repeatEachIndex?: number;
};

/**
 * Options of the OTLP request that the presenter passes to the builder
 */
export type OtlpBuildOptions = {
  /**
   * Metrics to export, all numeric metrics by default
   */
  metrics?: string[];

  /**
   * Attributes of the resource, replacing the service name and the run metadata
   */
  resourceAttributes?: Record<string, string>;
};

/**
 * Options of the OTLP presenter, which exports to an endpoint, a file or both
 */
export type OtlpPresenterOptions = OtlpBuildOptions & {
  /**
   * URL of the OTLP/HTTP collector, `/v1/metrics` is appended unless present
   */
  endpoint?: string;

  /**
   * Path of the file to write the OTLP/HTTP JSON request to
   */
  file?: string;

  /**
   * Headers of the request to the endpoint, e.g. for authorization; `Content-Type` is always `application/json`
   */
  headers?: Record<string, string>;

  /**
   * Milliseconds to wait for the endpoint, 10000 by default
   */
  timeoutMs?: number;
};

/**
 * Value of an OTLP attribute in the JSON encoding, 64-bit integers as decimal strings
 */
type OtlpAnyValue = {stringValue: string} | {intValue: string};

/**
 * Attribute of a resource or data point
 */
export type OtlpKeyValue = {
  key: string;
  value: OtlpAnyValue;
};

/**
 * Data point of a gauge, `asInt` as a decimal string and `asDouble` as a number
 */
export type OtlpNumberDataPoint = {
  attributes: OtlpKeyValue[];
  timeUnixNano: string;
} & ({asDouble: number} | {asInt: string});

/**
 * Gauge metric with its UCUM unit
 */
export type OtlpMetric = {
  name: string;
  unit: string;
  gauge: {
    dataPoints: OtlpNumberDataPoint[];
  };
};

/**
 * Body of a POST to `/v1/metrics` in the OTLP/HTTP JSON encoding
 */
export type OtlpExportMetricsServiceRequest = {
  resourceMetrics: Array<{
    resource: {
      attributes: OtlpKeyValue[];
    };
    scopeMetrics: Array<{
      scope: {
        name: string;
      };
      metrics: OtlpMetric[];
    }>;
  }>;
};
