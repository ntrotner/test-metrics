import {
  type SignatureMetric,
} from './signature-sequence.interfaces';

/**
 * Separator of the action types in `storeActions:sequence`; a sanitised action type never contains it
 */
export const storeActionsSequenceSeparator = ',';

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

/**
 * The md5 hash of the ordered events of the event log
 */
export const eventLogSignatureMetric = 'eventLogSignature';

/**
 * Path of the file with the events behind `eventLogSignature`, only written with the `outputDir` of the observer
 */
export const eventLogFileMetric = 'eventLogFile';

/**
 * String metrics that hold a sequence or its hash, by metric name, with the metric of their payload digest or entries
 */
export const signatureMetrics: ReadonlyMap<string, SignatureMetric> = new Map([
  [storeActionsSequenceMetric, {digest: storeActionsPayloadDigestMetric}],
  [eventLogSignatureMetric, {file: eventLogFileMetric}],
]);
