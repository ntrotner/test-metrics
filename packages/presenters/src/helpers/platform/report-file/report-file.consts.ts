/**
 * Attempts to remove a report that is still locked, e.g. by a virus scanner on Windows
 */
export const removeMaxRetries = 5;

/**
 * Milliseconds between two attempts to remove a report
 */
export const removeRetryDelay = 500;
