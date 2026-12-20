import type CDP from 'chrome-remote-interface';
import {
  type RequestSource,
} from './request-source.interfaces';

/**
 * Recorded requests per client of the recording target of `withPerformance`
 */
const requestSources = new WeakMap<CDP.Client, RequestSource>();

/**
 * Connect the recorded requests of a test to the client of its recording target
 *
 * @param client client of the recording target
 * @param source recorded requests
 */
export function registerRequestSource(client: CDP.Client, source: RequestSource): void {
  requestSources.set(client, source);
}

/**
 * Recorded requests of the test whose recording target the client belongs to
 *
 * @param client client of a target
 * @returns the source, or undefined if the client is not a recording target
 */
export function requestSourceOf(client: CDP.Client): RequestSource | undefined {
  return requestSources.get(client);
}
