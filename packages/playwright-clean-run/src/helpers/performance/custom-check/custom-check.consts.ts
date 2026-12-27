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

/**
 * Schemes, without their colon, a reported URL is reduced to. Any other text before a colon, like the one of `error: no price`, may be data of the page
 */
export const bareSchemes: ReadonlySet<string> = new Set(['data', 'blob', 'file', 'about', 'mailto', 'javascript', 'chrome-extension']);
