/**
 * Milliseconds to wait for Firefox to announce its WebDriver BiDi endpoint in the log
 */
export const bidiLogTimeout = 10_000;

/**
 * Milliseconds between two reads of the log while Firefox starts
 */
export const bidiLogPollInterval = 100;
