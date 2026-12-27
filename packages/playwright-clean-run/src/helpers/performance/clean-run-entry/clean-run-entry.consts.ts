/**
 * Kinds that are only recorded for a test that enables them with `extraKinds`
 */
export const optInKinds = ['console-warning', 'unexpected-host'] as const;

/**
 * Every kind of entry a baseline may hold, the opt-in ones also for a test that does not enable them
 */
export const entryKinds = ['console-error', 'page-error', 'http-error', 'request-failed', 'duplicate-get', ...optInKinds] as const;

/**
 * Name of a custom kind. It is printed and committed unmasked, and its colon keeps it apart from the built-in kinds
 */
export const customKindPattern = /^[a-z\d-]+:[a-z\d-]+$/;
