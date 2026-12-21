import {
  type SignatureMetric,
} from './signature-sequence.interfaces';

/**
 * Separator of the action types in `storeActions:sequence`; a sanitised action type never contains it
 */
export const storeActionsSequenceSeparator = ',';

/**
 * String metrics that hold a sequence, by metric name, with the metric of their payload digest
 */
export const signatureMetrics: ReadonlyMap<string, SignatureMetric> = new Map([
  ['storeActions:sequence', {digest: 'storeActions:payloadDigest'}],
]);
