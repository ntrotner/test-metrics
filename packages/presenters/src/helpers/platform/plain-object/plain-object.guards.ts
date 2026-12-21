/**
 * Whether a value is a plain object, not null and no array
 *
 * @param value parsed value
 */
export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
