import {
  storeActionsSequenceSeparator,
} from './signature-sequence.consts';

/**
 * Joins the entries of a sequence into the string value of a signature metric
 *
 * @param entries in order, none of them containing the separator
 */
export function joinSequence(entries: readonly string[]): string {
  return entries.join(storeActionsSequenceSeparator);
}

/**
 * Splits the string value of a signature metric into its entries, the empty string into none
 *
 * @param sequence as written by `joinSequence`
 */
export function splitSequence(sequence: string): string[] {
  return sequence === '' ? [] : sequence.split(storeActionsSequenceSeparator);
}
