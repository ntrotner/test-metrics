import {
  type RecordedRequest,
} from '@test-metrics/core';

/**
 * Source of the recorded requests of a test
 */
export type RequestSource = {
  readonly requests: RecordedRequest[];
};
