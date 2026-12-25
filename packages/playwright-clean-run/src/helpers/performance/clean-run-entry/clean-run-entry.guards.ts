import {
  entryKinds,
} from './clean-run-entry.consts';
import {
  type CleanRunEntry,
} from './clean-run-entry.interfaces';

/**
 * Whether parsed json of a baseline has a known kind and a text; its URL is not checked, as no baseline holds one
 *
 * @param value parsed json
 */
export function isAcceptedEntry(value: unknown): value is Omit<CleanRunEntry, 'url'> {
  if (typeof value !== 'object' || value === null || !('kind' in value) || !('text' in value)) {
    return false;
  }

  return typeof value.text === 'string' && new Set<unknown>(entryKinds).has(value.kind);
}
