import {
  type ObserverCapability,
} from '../../../types';

/**
 * Whether a browser client can run an observer: it runs if any capability it lists is available.
 * An observer that lists none needs the Chrome DevTools Protocol, as `MetricObserver.capabilities` defaults to `['cdp']`.
 *
 * @param capabilities what the observer needs, `undefined` for the default `['cdp']`
 * @param available what the browser client offers
 */
export function supportsObserver(capabilities: readonly ObserverCapability[] | undefined, available: readonly ObserverCapability[]): boolean {
  return (capabilities ?? ['cdp']).some(capability => available.includes(capability));
}
