import {
  md5,
  sanitizeStringInput,
} from '@test-metrics/core';
import {
  type ReportedTestStep,
} from '../../../types/reporter.interfaces';

/**
 * Get id and name from test hierarchy, the id also from the occurrence of a mark, so repeated marks of one name stay apart
 *
 * @param testStep step from test suite
 */
export function buildTestStepIdentifier(testStep: ReportedTestStep): {id: string; name: string} {
  const customName = testStep.titlePath().join(' > ');
  const customId = md5(customName + String(testStep.startTime) + String(testStep.occurrence ?? ''));

  return {id: sanitizeStringInput(customId), name: sanitizeStringInput(customName)};
}
