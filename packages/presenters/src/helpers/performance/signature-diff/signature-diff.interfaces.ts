/**
 * How the signature of a test or step changed against the baseline; `sequenceChanged` if only the hashes of the sequences
 * are known to differ
 */
export type SignatureChange = 'added' | 'removed' | 'reordered' | 'payloadChanged' | 'sequenceChanged';

/**
 * First entry where the recent sequence leaves the baseline; a side that has already ended has no entry
 */
export type SignatureDivergence = {
  index: number;
  baseline?: string | undefined;
  recent?: string | undefined;
  baselineLength: number;
  recentLength: number;
};

/**
 * Difference of a recent signature against the baseline, listing at most `maxListedEntries` entries each
 */
export type SignatureDiff = {
  /**
   * Empty if the signature did not change
   */
  changes: SignatureChange[];

  /**
   * Entries the recent sequence has more often than the baseline, in their recent order
   */
  added: string[];

  /**
   * Number of added entries, including those beyond the list
   */
  addedCount: number;

  /**
   * Entries the baseline sequence has more often than the recent one, in their baseline order
   */
  removed: string[];

  /**
   * Number of removed entries, including those beyond the list
   */
  removedCount: number;

  /**
   * Only for a signature whose entries were read from its files
   */
  firstDivergence?: SignatureDivergence | undefined;
};

/**
 * Values of a signature metric, its payload digest and the file of its entries, as stored in `EntitySummary.signatures`
 */
export type SignatureValues = {
  sequence: string;
  digest?: string | undefined;
  file?: string | undefined;
};
