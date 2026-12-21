import {
  percentDecimals,
  percentFactor,
  skippedScriptUrlPrefixes,
} from './coverage-summary.consts';
import {
  type CoverageRange,
  type CoverageSummary,
  type CoverageSummaryInput,
  type OffsetRange,
  type ScriptCoverage,
  type SweepFrame,
} from './coverage-summary.interfaces';

/**
 * Adds the characters of a frame from its cursor up to an offset to the used intervals, if the frame ran, and moves the
 * cursor there, so a nested range decides the characters it spans instead of its parent
 *
 * @param frame open range of the sweep
 * @param until offset the frame decides up to
 * @param used intervals the sweep collects
 */
function decideUntil(frame: SweepFrame, until: number, used: OffsetRange[]): void {
  const end = Math.min(until, frame.range.endOffset);
  if (end <= frame.cursor) {
    return;
  }

  if (frame.range.count > 0) {
    used.push({startOffset: frame.cursor, endOffset: end});
  }

  frame.cursor = end;
}

/**
 * Closes the innermost open range, deciding its remaining characters, and moves its parent past it
 *
 * @param stack open ranges of the sweep, innermost last
 * @param used intervals the sweep collects
 */
function closeInnermost(stack: SweepFrame[], used: OffsetRange[]): void {
  const frame = stack.pop();
  if (frame === undefined) {
    return;
  }

  decideUntil(frame, frame.range.endOffset, used);
  const parent = stack.at(-1);
  if (parent !== undefined) {
    parent.cursor = Math.max(parent.cursor, frame.range.endOffset);
  }
}

/**
 * Intervals of a script that ran, where the innermost range decides each character: an uncalled block inside a called
 * function is a hole, a called function inside an uncalled one counts
 *
 * @param ranges function and block ranges of one script
 */
function usedIntervals(ranges: readonly CoverageRange[]): OffsetRange[] {
  const sorted = ranges.toSorted((first, second) => first.startOffset - second.startOffset || second.endOffset - first.endOffset);
  const used: OffsetRange[] = [];
  const stack: SweepFrame[] = [];
  for (const range of sorted) {
    while ((stack.at(-1)?.range.endOffset ?? Number.POSITIVE_INFINITY) <= range.startOffset) {
      closeInnermost(stack, used);
    }

    const parent = stack.at(-1);
    if (parent !== undefined) {
      decideUntil(parent, range.startOffset, used);
    }

    stack.push({range, cursor: range.startOffset});
  }

  while (stack.length > 0) {
    closeInnermost(stack, used);
  }

  return used;
}

/**
 * Number of characters the intervals span within a length, each counted once where intervals overlap or touch
 *
 * @param intervals ranges of characters, in any order
 * @param length offset past which nothing counts
 */
function unionLength(intervals: readonly OffsetRange[], length = Number.POSITIVE_INFINITY): number {
  const clamped = intervals
    .map(interval => ({startOffset: Math.max(0, interval.startOffset), endOffset: Math.min(length, interval.endOffset)}))
    .filter(interval => interval.endOffset > interval.startOffset)
    .toSorted((first, second) => first.startOffset - second.startOffset);
  let total = 0;
  let reached = 0;
  for (const interval of clamped) {
    const start = Math.max(reached, interval.startOffset);
    if (interval.endOffset > start) {
      total += interval.endOffset - start;
      reached = interval.endOffset;
    }
  }

  return total;
}

/**
 * Share of unused characters in percent, rounded to the kept decimals, 0 when there is nothing to count
 *
 * @param unused characters that never ran
 * @param total characters counted
 */
function unusedPercent(unused: number, total: number): number {
  if (total === 0) {
    return 0;
  }

  return Number((unused / total * percentFactor).toFixed(percentDecimals));
}

/**
 * The scripts the page shipped, without those of browser extensions and internal pages, which count on neither side;
 * the observer reads the lengths of these scripts only
 *
 * @param scripts coverage of every script V8 ran
 */
export function pageScripts(scripts: readonly ScriptCoverage[]): ScriptCoverage[] {
  return scripts.filter(script => !skippedScriptUrlPrefixes.some(prefix => script.url.startsWith(prefix)));
}

/**
 * Total and used characters of the page's scripts; a script without a known length counts on neither side
 *
 * @param input covered scripts and their lengths
 */
function summarizeScripts(input: CoverageSummaryInput): Pick<CoverageSummary, 'jsTotalBytes' | 'jsUsedBytes' | 'jsUnusedBytes' | 'jsUnusedPercent'> {
  let total = 0;
  let used = 0;
  for (const script of pageScripts(input.scripts)) {
    const length = input.scriptLengths.get(script.scriptId);
    if (length !== undefined) {
      total += length;
      used += unionLength(usedIntervals(script.functions.flatMap(coverage => coverage.ranges)), length);
    }
  }

  return {
    jsTotalBytes: total,
    jsUsedBytes: used,
    jsUnusedBytes: total - used,
    jsUnusedPercent: unusedPercent(total - used, total),
  };
}

/**
 * Total and used characters of the page's stylesheets; everything outside a used rule counts as unused, also the
 * stylesheets without a used rule, as Chromium reports only the rules a style recalculation matched
 *
 * @param input tracked rules and the lengths of the stylesheets
 */
function summarizeRules(input: CoverageSummaryInput): Pick<CoverageSummary, 'cssTotalBytes' | 'cssUsedBytes' | 'cssUnusedBytes' | 'cssUnusedPercent'> {
  let total = 0;
  let used = 0;
  for (const [styleSheetId, length] of input.styleSheetLengths) {
    total += length;
    used += unionLength(input.rules.filter(rule => rule.used && rule.styleSheetId === styleSheetId), length);
  }

  return {
    cssTotalBytes: total,
    cssUsedBytes: used,
    cssUnusedBytes: total - used,
    cssUnusedPercent: unusedPercent(total - used, total),
  };
}

/**
 * Sums used and unused characters of the covered scripts and the page's stylesheets into flat metrics; a disabled side
 * has no keys
 *
 * @param input covered scripts and stylesheets with their lengths, rule usage and the sides to report
 */
export function summarizeCoverage(input: CoverageSummaryInput): CoverageSummary {
  return {
    ...(input.js ? summarizeScripts(input) : {}),
    ...(input.css ? summarizeRules(input) : {}),
  };
}
