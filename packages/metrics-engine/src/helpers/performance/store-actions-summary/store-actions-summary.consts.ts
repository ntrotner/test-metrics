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

/**
 * Number of actions in a test or step, without the ignored types
 */
export const storeActionsCountMetric = 'storeActions:count';

/**
 * Prefix of the count of one action type, e.g. `storeActions:count:user_load`
 */
export const storeActionsTypeCountPrefix = 'storeActions:count:';

/**
 * The ordered, sanitised action types
 */
export const storeActionsSequenceMetric = 'storeActions:sequence';

/**
 * The md5 digest over the types and payloads of the sequence
 */
export const storeActionsPayloadDigestMetric = 'storeActions:payloadDigest';

/**
 * Number of actions left out of the sequence or the per-type counts by the bounds
 */
export const storeActionsDroppedMetric = 'storeActions:dropped';
