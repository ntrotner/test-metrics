/**
 * Console API type that counts as a console error, `assert` and `warning` do not
 */
export const consoleErrorType = 'error';

/**
 * Entries kept per window without `maxEvents`, the counters are not limited
 */
export const defaultMaxEvents = 1000;

/**
 * Prefix of the event files without `filePrefix`
 */
export const defaultEventLogFilePrefix = 'eventLog';
