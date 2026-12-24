/**
 * Whether a state value holds further values, an object or an array, rather than being a leaf
 *
 * @param value value taken by value from the page
 */
export function isStateContainer(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
