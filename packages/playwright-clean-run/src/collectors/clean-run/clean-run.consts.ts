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
