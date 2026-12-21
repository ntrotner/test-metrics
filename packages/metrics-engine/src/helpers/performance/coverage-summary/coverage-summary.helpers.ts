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
  type RuleUsage,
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
 * Whether a script was shipped by the page, not by a browser extension or an internal page
 *
 * @param script coverage of one script
 */
function isPageScript(script: ScriptCoverage): boolean {
  return !skippedScriptUrlPrefixes.some(prefix => script.url.startsWith(prefix));
}

/**
 * Total and used characters of the page's scripts; a script without a known length counts on neither side
 *
 * @param input covered scripts and their lengths
 */
function summarizeScripts(input: CoverageSummaryInput): Pick<CoverageSummary, 'jsTotalBytes' | 'jsUsedBytes' | 'jsUnusedBytes' | 'jsUnusedPercent'> {
  let total = 0;
  let used = 0;
  for (const script of input.scripts.filter(coverage => isPageScript(coverage))) {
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
 * Total and used characters of the tracked rules; nested rules overlap their parent and count once, and the size of a
 * stylesheet outside its rules does not count
 *
 * @param rules ranges of the rules and whether they matched
 */
function summarizeRules(rules: readonly RuleUsage[]): Pick<CoverageSummary, 'cssTotalBytes' | 'cssUsedBytes' | 'cssUnusedBytes' | 'cssUnusedPercent'> {
  const total = unionLength(rules);
  const used = unionLength(rules.filter(rule => rule.used));
  return {
    cssTotalBytes: total,
    cssUsedBytes: used,
    cssUnusedBytes: total - used,
    cssUnusedPercent: unusedPercent(total - used, total),
  };
}

/**
 * Sums used and unused characters of the covered scripts and the tracked CSS rules into flat metrics; a disabled side
 * has no keys
 *
 * @param input covered scripts with their lengths, rule usage and the sides to report
 */
export function summarizeCoverage(input: CoverageSummaryInput): CoverageSummary {
  return {
    ...(input.js ? summarizeScripts(input) : {}),
    ...(input.css ? summarizeRules(input.rules) : {}),
  };
}
