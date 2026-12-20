import {
  type TestExecution,
} from '@test-metrics/core';

/**
 * Merged measurements of a test or step in one execution
 */
export type ExecutionEntry = {
  stepId: string;
  name: string;
  start: number;
  end: number;

  /**
   * Latest stop value per metric, preferring pages over other targets
   */
  values: Record<string, number>;
};

/**
 * Measurements of one execution of a test
 */
export type Execution = {
  name?: string;
  execution?: TestExecution | undefined;
  entries: Map<string, ExecutionEntry>;
};

/**
 * Executions of the same step of a test
 */
export type StepGroup = {
  name: string;
  occurrence: number;

  /**
   * Position of the step in the first execution that contains it
   */
  order: number;
  entries: ExecutionEntry[];
};
