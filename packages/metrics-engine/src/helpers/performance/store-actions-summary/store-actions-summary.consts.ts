/**
 * Characters an action type may not carry into a metric name, replaced by `_`
 */
export const unsafeActionTypeCharacters = /[^\w.:-]/g;

/**
 * Most characters of an action type, in the page and again after sanitising, as the page can forge its buffer
 */
export const maxTypeLength = 200;

/**
 * Separates the types and payloads in the payload digest; neither a sanitised type nor a JSON payload contains it
 */
export const digestFieldSeparator = '\u0000';
