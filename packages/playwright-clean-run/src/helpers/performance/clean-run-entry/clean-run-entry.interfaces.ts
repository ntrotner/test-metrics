/**
 * What a page can do wrong while its test passes
 */
export type CleanRunEntryKind = 'console-error' | 'page-error' | 'http-error' | 'request-failed' | 'duplicate-get';

/**
 * One thing a page did wrong, masked
 */
export type CleanRunEntry = {
  kind: CleanRunEntryKind;
  /**
   * Masked text, which identifies the entry together with its kind
   */
  text: string;
  /**
   * Masked URL of the request, never written anywhere
   */
  url?: string;
};
