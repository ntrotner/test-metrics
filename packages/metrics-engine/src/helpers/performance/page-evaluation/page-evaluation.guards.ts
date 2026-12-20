/**
 * Whether a value taken by value from the page is an object, as a missing entry arrives as null
 *
 * @param value result value of `Runtime.evaluate`
 */
export function isEvaluatedObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
