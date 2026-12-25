import {
  type entryKinds,
} from './clean-run-entry.consts';

/**
 * What a page can do wrong while its test passes
 */
export type CleanRunEntryKind = (typeof entryKinds)[number];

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
