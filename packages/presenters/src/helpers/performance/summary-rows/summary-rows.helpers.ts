import {
  type ResultAccumulator,
  type TargetMetric,
  testCaseParent,
} from '@test-metrics/core';
import {
  type OrderedSummaryRow,
  type SummaryRepeat,
  type SummaryRow,
} from './summary-rows.interfaces';

/**
 * Title of a test without the leading ` > ` of its path
 *
 * @param row merged test or step
 */
export function testTitle(row: SummaryRow): string {
  return row.name.replace(/^ > /, '');
}

/**
 * Title of a test, followed by its 1-based repeat if it ran more than once with `repeatEach`
 *
 * @param title title of the test
 * @param repeat 0-based repeat index of the test, undefined if it ran once
 */
export function repeatLabel(title: string, repeat: number | undefined): string {
  return repeat === undefined ? title : `${title} (repeat ${repeat + 1})`;
}

/**
 * Tests and steps of a run, each merged from all its chunks, as the summary presenters show them
 */
export class SummaryRows {
  /**
   * Merged measurements per test and step, keyed `<case id>|<step id>` like summarize-run
   */
  private readonly rows = new Map<string, SummaryRow>();

  /**
   * Merge a chunk: the earliest start, the latest end, the first metadata and repeat index, and the latest numeric stop values
   *
   * @param content chunk of the reporter
   */
  public add(content: ResultAccumulator): void {
    for (const [caseId, steps] of Object.entries(content)) {
      for (const [stepId, performance] of Object.entries(steps)) {
        const key = `${caseId}|${stepId}`;
        const row = this.rows.get(key) ?? {
          caseId, stepId, name: performance.name, isTest: stepId === testCaseParent, start: performance.startMeasurement, end: performance.endMeasurement, values: {},
        };
        row.start = Math.min(row.start, performance.startMeasurement);
        row.end = Math.max(row.end, performance.endMeasurement);
        row.metadata ??= performance.metadata;
        row.repeatEachIndex ??= performance.execution?.repeatEachIndex;

        this.collectValues(row, performance.stopMetrics);
        this.rows.set(key, row);
      }
    }
  }

  /**
   * Tests with their steps in order of execution, keyed like the entities of the comparison presenter, steps without a test last.
   * The comparison merges the repeats of a test into its first repeat, so every repeat refers to that one.
   */
  public ordered(): OrderedSummaryRow[] {
    const occurrences = new Map<string, number>();
    const rows = [...this.rows.values()].toSorted((a, b) => a.start - b.start);
    const repeats = this.repeatsOf(rows);
    const keyed = rows.map(row => {
      const occurrenceKey = `${row.caseId}|${row.name}`;
      const occurrence = occurrences.get(occurrenceKey) ?? 0;
      occurrences.set(occurrenceKey, occurrence + 1);
      const repeat = repeats.get(row.caseId);
      const caseKey = repeat?.firstCaseId ?? row.caseId;
      return {
        row, key: row.isTest ? caseKey : `${caseKey}|${row.name}|${occurrence}`, repeat: repeat?.index, occurrence,
      };
    });

    const tests = keyed.filter(({row}) => row.isTest);
    const orphans = keyed.filter(({row}) => !row.isTest && !tests.some(test => test.row.caseId === row.caseId));
    return [
      ...tests.flatMap(test => [test, ...keyed.filter(({row}) => !row.isTest && row.caseId === test.row.caseId)]),
      ...orphans,
    ];
  }

  /**
   * Keep the latest stop value of every numeric metric
   *
   * @param row merged test or step
   * @param stopMetrics stop measurements of a chunk
   */
  private collectValues(row: SummaryRow, stopMetrics: TargetMetric[]): void {
    for (const targetMetric of stopMetrics) {
      for (const [metric, value] of Object.entries(targetMetric.metric)) {
        // Pages describe the test better than workers or frames
        if (typeof value === 'number' && (targetMetric.type === 'page' || !(metric in row.values))) {
          row.values[metric] = value;
        }
      }
    }
  }

  /**
   * Repeat index and first repeat of every test that ran more than once with `repeatEach`
   *
   * @param rows merged tests and steps
   */
  private repeatsOf(rows: SummaryRow[]): Map<string, SummaryRepeat> {
    const repeats = new Map<string, SummaryRepeat>();
    for (const tests of this.repeatedTestsByName(rows)) {
      const first = this.firstRepeatOf(tests);
      for (const test of tests) {
        repeats.set(test.caseId, {index: test.repeatEachIndex ?? 0, firstCaseId: first.caseId});
      }
    }

    return repeats;
  }

  /**
   * The repeat with the lowest repeat index, which the comparison merges the others into
   *
   * @param tests repeats of one test
   */
  private firstRepeatOf(tests: [SummaryRow, ...SummaryRow[]]): SummaryRow {
    let [first] = tests;
    for (const test of tests) {
      if ((test.repeatEachIndex ?? 0) < (first.repeatEachIndex ?? 0)) {
        first = test;
      }
    }

    return first;
  }

  /**
   * Tests with a repeat index grouped by name, only the names that ran more than once
   *
   * @param rows merged tests and steps
   */
  private repeatedTestsByName(rows: SummaryRow[]): Array<[SummaryRow, ...SummaryRow[]]> {
    const testsByName = new Map<string, [SummaryRow, ...SummaryRow[]]>();
    for (const row of rows) {
      if (row.isTest && row.repeatEachIndex !== undefined) {
        const tests = testsByName.get(row.name);
        testsByName.set(row.name, tests === undefined ? [row] : [...tests, row]);
      }
    }

    return [...testsByName.values()].filter(tests => tests.length > 1);
  }
}
