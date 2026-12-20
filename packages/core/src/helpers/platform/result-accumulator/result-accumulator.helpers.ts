import {
  type ResultAccumulator,
} from '../../../types';
import {
  type StepEntry,
} from './result-accumulator.interfaces';

/**
 * Every test and step of a chunk, in the order they were written
 *
 * @param content chunk of measured tests and steps, where a test without steps is skipped
 */
export function stepEntriesOf(content: Record<string, ResultAccumulator[string] | undefined>): StepEntry[] {
  return Object.entries(content).flatMap(([caseId, steps]) => Object.entries(steps ?? {})
    .map(([stepId, performance]) => ({caseId, stepId, performance})));
}
