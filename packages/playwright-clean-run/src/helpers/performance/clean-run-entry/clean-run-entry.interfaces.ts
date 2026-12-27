import {
  type entryKinds,
  type optInKinds,
} from './clean-run-entry.consts';

/**
 * Kind of the entries a check of the user reports, `namespace:kind`
 */
export type CustomKind = `${string}:${string}`;

/**
 * What a page can do wrong while its test passes
 */
export type CleanRunEntryKind = (typeof entryKinds)[number] | CustomKind;

/**
 * Kind that is off until a test enables it
 */
export type OptInKind = (typeof optInKinds)[number];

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
