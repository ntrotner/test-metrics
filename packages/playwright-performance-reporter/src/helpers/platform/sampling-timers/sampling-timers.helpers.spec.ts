import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import {
  type SamplingKey,
} from './sampling-timers.interfaces';
import {
  SamplingTimers,
} from '.';

describe('SamplingTimers', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('should sample each metric at its interval until the test or step stops', () => {
    const timers = new SamplingTimers();
    const fast = vi.fn(async () => {});
    const slow = vi.fn(async () => {});
    const key: SamplingKey = {hook: 'onTestStep', caseId: 'case', stepId: 'step'};
    timers.start(key, [{intervalInMilliseconds: 10, sample: fast}, {intervalInMilliseconds: 25, sample: slow}]);

    vi.advanceTimersByTime(50);
    timers.stop(key);
    vi.advanceTimersByTime(50);

    expect({fast: fast.mock.calls.length, slow: slow.mock.calls.length}).toStrictEqual({fast: 5, slow: 2});
  });

  it('should keep sampling the same test under another hook', () => {
    const timers = new SamplingTimers();
    const sample = vi.fn(async () => {});
    timers.start({hook: 'onTest', caseId: 'case', stepId: 'step'}, [{intervalInMilliseconds: 10, sample}]);

    timers.stop({hook: 'onTestStep', caseId: 'case', stepId: 'step'});
    vi.advanceTimersByTime(20);
    timers.stop({hook: 'onTest', caseId: 'case', stepId: 'step'});

    expect(sample).toHaveBeenCalledTimes(2);
  });
});
