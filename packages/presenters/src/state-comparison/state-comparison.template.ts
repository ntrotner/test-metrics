import {
  type StateDiff,
} from '../helpers/performance/diff-state/diff-state.interfaces';
import {
  noValueLabel,
} from './state-comparison.consts';
import {
  type StateComparisonReport,
} from './state-comparison.interfaces';

/**
 * Escape text of the page state so it renders literally on one line and cannot inject Markdown or HTML
 *
 * @param text path, value or entry key
 */
function escapeMarkdown(text: string): string {
  return text.replaceAll(/[\\`*_[\]<>|#]/g, String.raw`\$&`).replaceAll(/[\r\n\u2028\u2029]+/g, ' ');
}

/**
 * Line `path: before → after` of one path
 *
 * @param path flattened path
 * @param before value in the baseline, or `(none)`
 * @param after value in the run, or `(none)`
 */
function renderDiffLine(path: string, before: string, after: string): string {
  return `- ${escapeMarkdown(path)}: ${escapeMarkdown(before)} → ${escapeMarkdown(after)}`;
}

/**
 * One line per path, `path: before → after`, with `(none)` for the side where the path is missing
 *
 * @param diff added, removed and changed paths of one entry
 */
function renderDiffLines(diff: StateDiff): string[] {
  return [
    ...Object.entries(diff.changed).map(([path, change]) => ({path, text: renderDiffLine(path, change.before, change.after)})),
    ...Object.entries(diff.added).map(([path, value]) => ({path, text: renderDiffLine(path, noValueLabel, value)})),
    ...Object.entries(diff.removed).map(([path, value]) => ({path, text: renderDiffLine(path, value, noValueLabel)})),
  ].toSorted((left, right) => (left.path < right.path ? -1 : Number(left.path > right.path))).map(({text}) => text);
}

/**
 * Status line of the report: what happened to the baseline, or whether the state matched it
 *
 * @param report written JSON report
 */
function renderStatus(report: StateComparisonReport): string {
  if (report.baselineInvalid !== undefined) {
    return `Baseline invalid: ${escapeMarkdown(report.baselineInvalid)}. It was not changed.`;
  }

  if (report.baselineCreated) {
    return 'Baseline created.';
  }

  if (report.baselineUpdated) {
    return 'Baseline updated.';
  }

  const count = Object.keys(report.entries).length;
  return count === 0 ? 'No state differs from the baseline.' : `${count} test(s) or step(s) differ from the baseline.`;
}

/**
 * Markdown report of a state comparison, a section per entry with a line per differing path
 *
 * @param report written JSON report, already masked
 */
export function renderStateComparisonMarkdown(report: StateComparisonReport): string {
  const sections = Object.entries(report.entries).map(([key, diff]) => [`### ${escapeMarkdown(key)}`, '', ...renderDiffLines(diff)].join('\n'));
  const status = report.failed ? `**Failed.** ${renderStatus(report)}` : renderStatus(report);
  return `${['## App state comparison', '', status, ...sections.flatMap(section => ['', section])].join('\n')}\n`;
}
