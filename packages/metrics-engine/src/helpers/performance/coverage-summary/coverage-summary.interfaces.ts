/**
 * Span of characters in a script or stylesheet, in UTF-16 characters as V8 counts them, end exclusive
 */
export type OffsetRange = {
  startOffset: number;
  endOffset: number;
};

/**
 * Range of a function or block of `Profiler.takePreciseCoverage`
 */
export type CoverageRange = OffsetRange & {

  /**
   * How often the range ran; with `callCount: false` only 0 or 1
   */
  count: number;
};

/**
 * Function of a covered script, its first range spans the whole function, the others are nested blocks
 */
export type FunctionCoverage = {
  ranges: CoverageRange[];
};

/**
 * Coverage of one script, as `Profiler.takePreciseCoverage` returns it, reduced to the fields a summary reads
 */
export type ScriptCoverage = {
  scriptId: string;
  url: string;
  functions: FunctionCoverage[];
};

/**
 * Result of `Profiler.takePreciseCoverage`
 */
export type PreciseCoverageResult = {
  result: ScriptCoverage[];
};

/**
 * Range of a CSS rule of `CSS.stopRuleUsageTracking`, its offsets within the stylesheet it belongs to
 */
export type RuleUsage = OffsetRange & {
  styleSheetId: string;
  used: boolean;
};

/**
 * Result of `CSS.stopRuleUsageTracking`
 */
export type RuleUsageResult = {
  ruleUsage: RuleUsage[];
};

/**
 * Result of `Debugger.getScriptSource`, whose length is the size of the script
 */
export type ScriptSourceResult = {
  scriptSource: string;
};

/**
 * Result of `CSS.getStyleSheetText`, whose length is the size of the stylesheet
 */
export type StyleSheetTextResult = {
  text: string;
};

/**
 * Event `CSS.styleSheetAdded`, reduced to the fields that tell which stylesheets the page shipped
 */
export type StyleSheetAddedEvent = {
  header: {
    styleSheetId: string;
    origin: string;
  };
};

/**
 * Event `CSS.styleSheetRemoved`
 */
export type StyleSheetRemovedEvent = {
  styleSheetId: string;
};

/**
 * What a coverage summary counts: the covered scripts and their lengths, the rules, and which sides to report
 */
export type CoverageSummaryInput = {
  js: boolean;
  css: boolean;
  scripts: ScriptCoverage[];

  /**
   * Length of each script by its id; a script without a length counts on neither side
   */
  scriptLengths: ReadonlyMap<string, number>;
  rules: RuleUsage[];

  /**
   * Length of each stylesheet of the page by its id; the rules of any other stylesheet count on neither side
   */
  styleSheetLengths: ReadonlyMap<string, number>;
};

/**
 * Used and unused characters of JS and CSS; a disabled side has no keys
 */
export type CoverageSummary = {
  jsTotalBytes?: number;
  jsUsedBytes?: number;
  jsUnusedBytes?: number;

  /**
   * Share of unused JS, 0 to 100 with two decimals, 0 without any JS
   */
  jsUnusedPercent?: number;
  cssTotalBytes?: number;
  cssUsedBytes?: number;
  cssUnusedBytes?: number;

  /**
   * Share of unused CSS, 0 to 100 with two decimals, 0 without any stylesheet
   */
  cssUnusedPercent?: number;
};

/**
 * Open range of the sweep over a script's ranges, with the offset up to which its characters are already decided
 */
export type SweepFrame = {
  range: CoverageRange;
  cursor: number;
};
