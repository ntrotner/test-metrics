/**
 * Durations of the requests of a test or step, measured once between its start and stop by `requestTiming`
 */
const requestDurationPrefixes = ['requestDuration', 'requestTtfb', 'apiRequestDuration'];

/**
 * Whether a metric is a request duration of `requestTiming`
 *
 * @param metricName as reported by an observer, e.g. `requestDuration:checkout`
 */
export function isRequestDuration(metricName: string): boolean {
  return requestDurationPrefixes.some(prefix => metricName.startsWith(prefix));
}
