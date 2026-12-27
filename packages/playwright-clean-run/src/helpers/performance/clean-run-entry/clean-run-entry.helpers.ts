import {
  inspect,
} from 'node:util';
import {
  optInKinds,
} from './clean-run-entry.consts';
import {
  isOptInKind,
} from './clean-run-entry.guards';
import {
  type CleanRunEntry,
  type OptInKind,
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

/**
 * Checks `extraKinds` at runtime, as a config in JavaScript has no types and a misspelled kind would silently check nothing
 *
 * @param value kinds as the user wrote them, none enable nothing
 * @throws if it is not an array or holds anything but opt-in kinds
 */
export function parseExtraKinds(value: unknown = []): ReadonlySet<OptInKind> {
  const kindList = optInKinds.map(kind => `'${kind}'`).join(', ');
  if (!Array.isArray(value)) {
    throw new TypeError(`\`extraKinds\` of \`cleanRun\` has to be an array of the kinds ${kindList}`);
  }

  const elements: unknown[] = value;
  const kinds = new Set<OptInKind>();
  // Unlike the array methods, the loop visits the holes of a sparse array as well
  for (const element of elements) {
    if (!isOptInKind(element)) {
      throw new TypeError(`The value ${inspect(element)} in \`extraKinds\` of \`cleanRun\` is not one of ${kindList}`);
    }

    kinds.add(element);
  }

  return kinds;
}
