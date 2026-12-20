import {
  type TestPerformance,
} from '../../../types';

/**
 * A test or step of a chunk, with the ids it is stored under
 */
export type StepEntry = {
  caseId: string;
  stepId: string;
  performance: TestPerformance;
};
