import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  buildTestPerformance,
} from '../../platform/test-case';
import {
  sampledChunkOf,
} from '.';

describe('sampledChunkOf', () => {
  const sample = {metrics: [{metric: {usedJsHeapSize: 1}}], end: 2000, duration: 5};

  it('should add the sample to a copy of the latest test or step', () => {
    const results = {case: {step: buildTestPerformance('step')}};
    const chunk = sampledChunkOf(results, {caseId: 'case', stepId: 'step', name: 'step'}, sample);

    expect(chunk['case']?.['step']).toMatchObject({endMeasurement: 2000, endMeasurementOffset: 5, samplingMetrics: [{metric: {usedJsHeapSize: 1}}]});
    expect(results.case.step.samplingMetrics).toStrictEqual([]);
  });

  it('should create the test or step when the results do not have it yet', () => {
    const chunk = sampledChunkOf({}, {caseId: 'case', stepId: 'step', name: 'step'}, sample);

    expect(chunk['case']?.['step']).toMatchObject({name: 'step', samplingMetrics: [{metric: {usedJsHeapSize: 1}}]});
  });
});
