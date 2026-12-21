/**
 * Path segments whose values are masked unless `secretPattern` replaces or disables it
 */
export const defaultSecretPattern = /token|password|passwd|secret|authorization|cookie|api[-_]?key/i;

/**
 * Placeholder of a value masked as a secret
 */
export const maskedValue = '[masked]';

/**
 * Joins the segments of a flattened path, e.g. `items.0.id`
 */
export const pathSeparator = '.';

/**
 * Flags that make `RegExp.test` keep a position between calls
 */
export const statefulRegExpFlags = /[gy]/g;
