import {
  type Metric,
} from '../../../types';

/**
 * Copies the listed keys of a value read from a page into a metric, e.g. the result of an evaluated expression.
 *
 * The page controls the value, so only own keys that are listed and of their type are copied:
 * finite numbers for `numberKeys`, strings for `stringKeys`. Anything else, e.g. `__proto__`, is left out.
 *
 * @param value value read from the page
 * @param numberKeys keys whose values are finite numbers
 * @param stringKeys keys whose values are strings
 */
export function pickMetrics(value: unknown, numberKeys: readonly string[], stringKeys: readonly string[] = []): Metric {
  if (typeof value !== 'object' || value === null) {
    return {};
  }

  const picked: Metric = {};
  for (const key of numberKeys) {
    const metric: unknown = Object.hasOwn(value, key) ? Reflect.get(value, key) : undefined;
    if (typeof metric === 'number' && Number.isFinite(metric)) {
      picked[key] = metric;
    }
  }

  for (const key of stringKeys) {
    const metric: unknown = Object.hasOwn(value, key) ? Reflect.get(value, key) : undefined;
    if (typeof metric === 'string') {
      picked[key] = metric;
    }
  }

  return picked;
}
