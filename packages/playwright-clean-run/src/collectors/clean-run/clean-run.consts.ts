/**
 * Start of the console error Chrome prints itself for a response or request that failed
 */
export const chromeNetworkMessage = 'Failed to load resource:';

/**
 * Text of an entry whose message cannot be read or masked
 */
export const unreadablePlaceholder = '[unreadable message]';

/**
 * Lowest HTTP status of a response that is an error
 */
export const firstErrorStatus = 400;

/**
 * Error of a request the page or a navigation gave up, which nothing went wrong with
 */
export const abortedError = 'net::ERR_ABORTED';

/**
 * The name of a Chrome error and nothing else, which holds no secret, but may be long enough to be masked as a token
 */
export const chromeErrorPattern = /^net::ERR_[A-Z\d_]+$/;

/**
 * Resource types of the requests a script sends itself
 */
export const fetchTypes: ReadonlySet<string> = new Set(['fetch', 'xhr']);

/**
 * URL of a request that goes to a host, unlike `blob:https://...`, which has an origin as well
 */
export const httpUrlPattern = /^https?:/i;

/**
 * URL of a page that has not loaded a document yet
 */
export const blankUrl = 'about:blank';

/**
 * Error of a context that is watched too late, which names no URL, as it could hold a secret
 */
export const lateWatchMessage = 'watchContext() of playwright-clean-run has to be called before a page of the context leaves about:blank, '
  + 'as what happened before is lost. Call it right after browser.newContext().';

/**
 * Error of a context that is watched when nothing it does can count any more
 */
export const judgedWatchMessage = 'watchContext() of playwright-clean-run was called after the test was judged. Call it during the test whose context it is.';
