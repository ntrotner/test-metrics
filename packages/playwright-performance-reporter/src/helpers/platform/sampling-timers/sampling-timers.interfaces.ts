import {
  type Hooks,
} from '@test-metrics/core';

/**
 * Test or step that is sampled, and the hook whose sampling it is
 */
export type SamplingKey = {
  hook: Hooks;
  caseId: string;
  stepId: string;
};

/**
 * Metric that is sampled at its own interval
 */
export type Sampler = {
  intervalInMilliseconds: number;
  sample: () => Promise<void>;
};
