import {
  type Sampler,
  type SamplingKey,
} from './sampling-timers.interfaces';

/**
 * Intervals of the sampled metrics of the running tests and steps, which all have to be cleared when the test or step ends
 */
export class SamplingTimers {
  private readonly intervals = new Map<string, Array<ReturnType<typeof setInterval>>>();

  /**
   * Sample each metric at its interval until `stop` is called with the same key
   *
   * @param key test or step and its hook
   * @param samplers metrics with their interval
   */
  public start(key: SamplingKey, samplers: Sampler[]): void {
    this.intervals.set(keyOf(key), samplers.map(sampler => setInterval(sampler.sample, sampler.intervalInMilliseconds)));
  }

  /**
   * Stop sampling a test or step, without effect if it isn't sampled
   *
   * @param key test or step and its hook
   */
  public stop(key: SamplingKey): void {
    for (const interval of this.intervals.get(keyOf(key)) ?? []) {
      clearInterval(interval);
    }

    this.intervals.delete(keyOf(key));
  }
}

function keyOf({hook, caseId, stepId}: SamplingKey): string {
  return `${hook}:${caseId}${stepId}`;
}
