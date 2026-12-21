/**
 * How the signature of a test or step changed against the baseline
 */
export type SignatureChange = 'added' | 'removed' | 'reordered' | 'payloadChanged';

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
};

/**
 * Values of a signature metric and its payload digest, as stored in `EntitySummary.signatures`
 */
export type SignatureValues = {
  sequence: string;
  digest?: string | undefined;
};
