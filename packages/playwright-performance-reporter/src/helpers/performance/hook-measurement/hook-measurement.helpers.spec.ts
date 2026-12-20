import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  buildTestPerformance,
} from '../../platform/test-case';
import {
  withHookMeasurement,
} from '.';

describe('withHookMeasurement', () => {
  it('should add the start metrics and timing without changing the given performance', () => {
    const performance = {...buildTestPerformance('step'), startMetrics: [{metric: {value: 1}}]};

    const measured = withHookMeasurement(performance, {
      hookOrder: 'onStart', metrics: [{metric: {value: 2}}], end: 100, duration: 5,
    }, undefined);

    expect({measured, unchanged: performance.startMetrics}).toStrictEqual({
      measured: {
        ...performance, startMeasurement: 100, startMeasurementOffset: 5, startMetrics: [{metric: {value: 1}}, {metric: {value: 2}}],
      },
      unchanged: [{metric: {value: 1}}],
    });
  });

  it('should add the stop metrics and timing', () => {
    const performance = buildTestPerformance('step');

    const measured = withHookMeasurement(performance, {
      hookOrder: 'onStop', metrics: [{metric: {value: 2}}], end: 200, duration: 7,
    }, undefined);

    expect(measured).toStrictEqual({
      ...performance, endMeasurement: 200, endMeasurementOffset: 7, stopMetrics: [{metric: {value: 2}}],
    });
  });
});
