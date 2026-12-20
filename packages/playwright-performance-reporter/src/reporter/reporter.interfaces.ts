import {
  type Hooks,
  type ResultAccumulator,
  type SupportedBrowsers,
} from '@test-metrics/core';
import {
  type MetricsEngine,
} from '@test-metrics/metrics-engine';

/**
 * Playwright hook of a measurement
 */
export type HookKind = 'testBegin' | 'stepBegin' | 'stepEnd' | 'testEnd';

/**
 * Browser connection and active test or step of a worker
 */
export type WorkerContext = {
  metricsEngine: MetricsEngine;
  latestCaseId?: string;
  latestStepId?: string;
  latestName?: string;

  /**
   * Hooks of the worker that ran or are still running, in the order Playwright called them.
   * Playwright doesn't await the hooks, so without the queue the start of a step could run
   * while the stop of the previous step is still measuring, or the test end could close the
   * connection before the last step was measured.
   */
  hookQueue: Promise<void>;

  /**
   * Consecutive hooks of the same kind, which start after all hooks of the worker before them
   */
  hookBatch?: {kind: HookKind; start: Promise<void>};
};

/**
 * Test or step whose metrics a hook measures, and the results the measurements go into
 */
export type MeasurementTarget = {
  results: ResultAccumulator;
  caseId: string;
  stepId: string;
  hook: Hooks;
  browser: SupportedBrowsers;
};

/**
 * Step the port mode measures, with the browser of its worker
 */
export type MeasuredStep = {
  browserName: SupportedBrowsers;
  caseIdentifier: {id: string; name: string};
  stepIdentifier: {id: string; name: string};
};
