/**
 * Overwrite the defaults in `target` with the options that are set in `source`
 *
 * @param target defaults, changed in place
 * @param source options of the user, whose keys replace those of the defaults
 * @returns the changed defaults
 */
export function assignConfig<T extends Record<string, unknown>>(target: T, source?: Partial<T>): T {
  return Object.assign(target, source);
}
