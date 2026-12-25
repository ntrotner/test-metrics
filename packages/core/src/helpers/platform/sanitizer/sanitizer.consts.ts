/**
 * Names whose values are treated as secrets, e.g. `accessToken` or `x-api-key`
 *
 * Has no flags that make `RegExp.test` keep a position, so callers can share it
 */
export const defaultSecretPattern = /token|password|passwd|secret|authorization|cookie|api[-_]?key/i;
