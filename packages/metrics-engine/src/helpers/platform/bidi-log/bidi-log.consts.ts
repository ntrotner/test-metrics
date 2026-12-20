/**
 * Milliseconds to wait for Firefox to announce its WebDriver BiDi endpoint in the log
 */
export const bidiLogTimeout = 10_000;

/**
 * Milliseconds between two reads of the log while Firefox starts
 */
export const bidiLogPollInterval = 100;

/**
 * Bytes read from the start of the log, as Firefox announces its endpoint at startup and the log keeps growing
 */
export const bidiLogReadLength = 256 * 1024;
