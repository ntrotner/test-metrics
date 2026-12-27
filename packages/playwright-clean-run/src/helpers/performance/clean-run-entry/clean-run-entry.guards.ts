import {
  customKindPattern,
  entryKinds,
  optInKinds,
} from './clean-run-entry.consts';
import {
  type CleanRunEntry,
  type CustomKind,
  type OptInKind,
} from './clean-run-entry.interfaces';

/**
 * Whether a value names a custom kind, which no check has to report
 *
 * @param value name of a check or kind of a baseline
 */
export function isCustomKind(value: unknown): value is CustomKind {
  return typeof value === 'string' && customKindPattern.test(value);
}

/**
 * Whether parsed json of a baseline has a known kind and a text; its URL is not checked, as no baseline holds one
 *
 * @param value parsed json
 */
export function isAcceptedEntry(value: unknown): value is Omit<CleanRunEntry, 'url'> {
  if (typeof value !== 'object' || value === null || !('kind' in value) || !('text' in value)) {
    return false;
  }

  return typeof value.text === 'string' && (new Set<unknown>(entryKinds).has(value.kind) || isCustomKind(value.kind));
}

/**
 * Whether a value names a kind that a test can enable, which the kinds that are always on do not
 *
 * @param value element of `extraKinds` as the user wrote it
 */
export function isOptInKind(value: unknown): value is OptInKind {
  return new Set<unknown>(optInKinds).has(value);
}
