import {
  type OrderedSummaryRow,
  repeatLabel,
  testTitle,
} from '../summary-rows';
import {
  firstDuplicateNumber,
  unknownTestTitle,
} from './case-names.consts';
import {
  type CaseName,
  type NamedSummaryRow,
} from './case-names.interfaces';

/**
 * Key of a pair of classname and name in the set of taken names
 *
 * @param classname classname of the testcase
 * @param name name of the testcase
 */
function keyOf(classname: string, name: string): string {
  return `${classname}\n${name}`;
}

/**
 * The name itself if its classname doesn't have it yet, else the first free `name (n)` from 2 on
 *
 * @param taken keys of the pairs of classname and name already named
 * @param classname classname of the testcase, undefined for a test, whose classname is its name
 * @param name preferred name of the testcase
 */
function uniqueName(taken: ReadonlySet<string>, classname: string | undefined, name: string): string {
  let candidate = name;
  for (let number = firstDuplicateNumber; taken.has(keyOf(classname ?? candidate, candidate)); number++) {
    candidate = `${name} (${number})`;
  }

  return candidate;
}

/**
 * Preferred name of a row: tests with their repeat, steps with their occurrence within the test
 *
 * @param ordered test or step in order of execution
 */
function preferredName({row, repeat, occurrence}: OrderedSummaryRow): string {
  const title = testTitle(row);
  if (row.isTest) {
    return repeatLabel(title, repeat);
  }

  return occurrence > 0 ? `${title} (${occurrence + 1})` : title;
}

/**
 * Name the tests and steps of a report, so reports of the same run name them alike.
 * A test is its own class, its steps are cases of that class, and steps without a test go to the class `(unknown test)`.
 * A name already taken in its class gets the first free number from 2 on; the case id is never part of a name.
 *
 * @param rows tests and steps in order of execution
 */
export function nameCases(rows: OrderedSummaryRow[]): NamedSummaryRow[] {
  const taken = new Set<string>();
  const classnames = new Map<string, string>();
  return rows.map(ordered => {
    const {row} = ordered;
    const stepClassname = row.isTest ? undefined : classnames.get(row.caseId) ?? unknownTestTitle;
    const name = uniqueName(taken, stepClassname, preferredName(ordered));
    const classname = stepClassname ?? name;
    taken.add(keyOf(classname, name));
    if (row.isTest) {
      classnames.set(row.caseId, name);
    }

    return {...ordered, classname, name};
  });
}

/**
 * Name of one more test-level case after the named rows, numbered like a test if a row already has the title
 *
 * @param named tests and steps already named by `nameCases`
 * @param title preferred name of the case
 */
export function freeTestName(named: CaseName[], title: string): string {
  return uniqueName(new Set(named.map(({classname, name}) => keyOf(classname, name))), undefined, title);
}
