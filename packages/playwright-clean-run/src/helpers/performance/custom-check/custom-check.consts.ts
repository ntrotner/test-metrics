/**
 * What is wrong with a check that throws
 */
export const threwProblem = 'threw an error. It is not shown, as it may hold data of the page.';

/**
 * What is wrong with a check that returns a promise
 */
export const promiseProblem = 'returned a promise. A check has to be synchronous; its listeners may be async.';

/**
 * What is wrong with a check that reports something else than a finding
 */
export const malformedProblem = 'reported a finding it cannot use: give either a string `message`, '
  + 'or a string `url` with an optional string `detail`. What it passed is not shown.';

/**
 * Whitespace and control characters, which the masking would leave in a relative URL as they are
 */
export const unescapedPattern = /[\s\p{Cc}]/gu;
