import {
  type SignatureDiff,
} from './signature-diff.interfaces';

/**
 * Most added or removed entries a signature diff lists, so a report stays readable for long sequences
 */
export const maxListedEntries = 20;

/**
 * Diff of two sequences without a difference
 */
export const emptySignatureDiff: SignatureDiff = {
  changes: [], added: [], addedCount: 0, removed: [], removedCount: 0,
};
