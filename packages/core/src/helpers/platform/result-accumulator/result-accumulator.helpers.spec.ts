import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  type TestPerformance,
  testCaseParent,
} from '../../../types';
import {
  stepEntriesOf,
} from '.';

function performanceOf(name: string): TestPerformance {
  return {
    name, startMeasurement: 0, endMeasurement: 0, startMetrics: [], stopMetrics: [], samplingMetrics: [],
  };
}

describe('stepEntriesOf', () => {
  it('should list every step of every test in order', () => {
    const content = {
      first: {[testCaseParent]: performanceOf('first test'), step: performanceOf('first step')},
      second: {[testCaseParent]: performanceOf('second test')},
    };

    expect(stepEntriesOf(content)).toStrictEqual([
      {caseId: 'first', stepId: testCaseParent, performance: performanceOf('first test')},
      {caseId: 'first', stepId: 'step', performance: performanceOf('first step')},
      {caseId: 'second', stepId: testCaseParent, performance: performanceOf('second test')},
    ]);
  });

  it('should skip a test without steps, as read from a malformed chunk', () => {
    // @ts-expect-error -- a chunk read from a file can have a test without steps
    expect(stepEntriesOf({broken: null, intact: {step: performanceOf('step')}})).toStrictEqual([
      {caseId: 'intact', stepId: 'step', performance: performanceOf('step')},
    ]);
  });
});
