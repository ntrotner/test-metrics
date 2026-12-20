import {
  type GarbageCollectorObserverOptions,
  type MeasurePlugin,
  type MetricObserver,
} from '../../../types';

/**
 * Add a plugin to an observer if a condition holds
 *
 * @param condition whether the observer gets the plugin
 * @param plugin plugin to add
 * @param observer observer that runs the plugin before it measures
 */
function enhancePlugin<T>(
  condition: boolean,
  plugin: MeasurePlugin<T>,
  observer: MetricObserver<T>,
): void {
  if (condition) {
    observer.plugins.push(plugin);
  }
}

/**
 * Add the garbage collection plugin to an observer if its options ask for it
 *
 * @param garbageCollectorPlugin plugin that triggers the garbage collection
 * @param observer observer that runs the plugin before it measures
 * @param options options of the observer, `triggerGarbageCollectionOnObserve` adds the plugin
 */
export function enhanceGarbageCollectionPlugin<T>(
  garbageCollectorPlugin: MeasurePlugin<T>,
  observer: MetricObserver<T>,
  options?: GarbageCollectorObserverOptions,
): void {
  enhancePlugin(Boolean(options?.triggerGarbageCollectionOnObserve), garbageCollectorPlugin, observer);
}
