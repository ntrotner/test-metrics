import {
  type CleanRunEntry,
} from './clean-run-entry.interfaces';

/**
 * Compares by code units, as the order of a locale differs between machines
 *
 * @param a text to compare
 * @param b text to compare with
 */
function compareCodeUnits(a: string, b: string): number {
  if (a === b) {
    return 0;
  }

  return a < b ? -1 : 1;
}

/**
 * Keeps the first of the entries with equal kind and text, sorted by both, so the order in which a page fails does not matter
 *
 * @param entries entries in any order
 */
export function distinctEntries(entries: readonly CleanRunEntry[]): CleanRunEntry[] {
  const sorted = entries.toSorted((a, b) => compareCodeUnits(a.kind, b.kind) || compareCodeUnits(a.text, b.text));
  return sorted.filter(({kind, text}, index) => {
    const previous = sorted[index - 1];
    return previous?.kind !== kind || previous.text !== text;
  });
}
