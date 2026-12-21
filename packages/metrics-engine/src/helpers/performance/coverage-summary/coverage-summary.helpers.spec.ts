import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  type CoverageRange,
  type CoverageSummaryInput,
  type RuleUsage,
  type ScriptCoverage,
} from './coverage-summary.interfaces';
import {
  summarizeCoverage,
} from './coverage-summary.helpers';

/**
 * Script with one function per list of ranges, its first range the function itself
 */
const script = (scriptId: string, functions: CoverageRange[][], url = `https://coverage.example/${scriptId}.js`): ScriptCoverage => ({
  scriptId,
  url,
  functions: functions.map(ranges => ({ranges})),
});

/**
 * Input of JS only, with the scripts and their lengths
 */
const jsInput = (scripts: ScriptCoverage[], scriptLengths: Array<[string, number]>): CoverageSummaryInput => ({
  js: true,
  css: false,
  scripts,
  scriptLengths: new Map(scriptLengths),
  rules: [],
});

/**
 * Input of CSS only, with the rules
 */
const cssInput = (rules: RuleUsage[]): CoverageSummaryInput => ({
  js: false,
  css: true,
  scripts: [],
  scriptLengths: new Map(),
  rules,
});

describe('summarizeCoverage', () => {
  it('counts a script whose whole source ran as fully used', () => {
    const summary = summarizeCoverage(jsInput([script('1', [[{startOffset: 0, endOffset: 100, count: 1}]])], [['1', 100]]));

    expect(summary).toStrictEqual({
      jsTotalBytes: 100,
      jsUsedBytes: 100,
      jsUnusedBytes: 0,
      jsUnusedPercent: 0,
    });
  });

  it('counts a function that was never called as unused', () => {
    const summary = summarizeCoverage(jsInput([
      script('1', [[{startOffset: 0, endOffset: 200, count: 1}], [{startOffset: 150, endOffset: 200, count: 0}]]),
    ], [['1', 200]]));

    expect(summary).toStrictEqual({
      jsTotalBytes: 200,
      jsUsedBytes: 150,
      jsUnusedBytes: 50,
      jsUnusedPercent: 25,
    });
  });

  it('counts a block that never ran inside a called function as a hole', () => {
    const summary = summarizeCoverage(jsInput([
      script('1', [[{startOffset: 0, endOffset: 100, count: 1}, {startOffset: 20, endOffset: 60, count: 0}]]),
    ], [['1', 100]]));

    expect(summary).toStrictEqual({
      jsTotalBytes: 100,
      jsUsedBytes: 60,
      jsUnusedBytes: 40,
      jsUnusedPercent: 40,
    });
  });

  it('counts a block that never ran at the start of a called function as a hole', () => {
    const summary = summarizeCoverage(jsInput([
      script('1', [[{startOffset: 0, endOffset: 50, count: 0}, {startOffset: 0, endOffset: 100, count: 1}]]),
    ], [['1', 100]]));

    expect(summary).toStrictEqual({
      jsTotalBytes: 100,
      jsUsedBytes: 50,
      jsUnusedBytes: 50,
      jsUnusedPercent: 50,
    });
  });

  it('counts a called function nested in an uncalled one as used, the innermost range deciding', () => {
    const summary = summarizeCoverage(jsInput([
      script('1', [
        [{startOffset: 0, endOffset: 100, count: 1}],
        [{startOffset: 10, endOffset: 90, count: 0}],
        [{startOffset: 30, endOffset: 50, count: 1}, {startOffset: 35, endOffset: 40, count: 0}],
      ]),
    ], [['1', 100]]));

    expect(summary).toStrictEqual({
      jsTotalBytes: 100,
      jsUsedBytes: 35,
      jsUnusedBytes: 65,
      jsUnusedPercent: 65,
    });
  });

  it('counts overlapping and touching used ranges of a script once', () => {
    const summary = summarizeCoverage(jsInput([
      script('1', [
        [{startOffset: 0, endOffset: 100, count: 0}],
        [{startOffset: 10, endOffset: 30, count: 1}],
        [{startOffset: 20, endOffset: 40, count: 1}],
        [{startOffset: 40, endOffset: 50, count: 1}],
      ]),
    ], [['1', 100]]));

    expect(summary).toStrictEqual({
      jsTotalBytes: 100,
      jsUsedBytes: 40,
      jsUnusedBytes: 60,
      jsUnusedPercent: 60,
    });
  });

  it('counts no used characters past the length of a script', () => {
    const summary = summarizeCoverage(jsInput([script('1', [[{startOffset: 0, endOffset: 500, count: 1}]])], [['1', 80]]));

    expect(summary).toStrictEqual({
      jsTotalBytes: 80,
      jsUsedBytes: 80,
      jsUnusedBytes: 0,
      jsUnusedPercent: 0,
    });
  });

  it('leaves out scripts of extensions and internal pages', () => {
    const summary = summarizeCoverage(jsInput([
      script('1', [[{startOffset: 0, endOffset: 10, count: 1}]]),
      script('2', [[{startOffset: 0, endOffset: 50, count: 0}]], 'extension:///content.js'),
      script('3', [[{startOffset: 0, endOffset: 50, count: 0}]], 'chrome-extension://abc/content.js'),
      script('4', [[{startOffset: 0, endOffset: 50, count: 0}]], 'about:blank'),
      script('5', [[{startOffset: 0, endOffset: 10, count: 0}]], ''),
    ], [['1', 10], ['2', 50], ['3', 50], ['4', 50], ['5', 10]]));

    expect(summary).toStrictEqual({
      jsTotalBytes: 20,
      jsUsedBytes: 10,
      jsUnusedBytes: 10,
      jsUnusedPercent: 50,
    });
  });

  it('counts a script without a known length on neither side', () => {
    const summary = summarizeCoverage(jsInput([
      script('1', [[{startOffset: 0, endOffset: 40, count: 1}]]),
      script('2', [[{startOffset: 0, endOffset: 60, count: 1}]]),
    ], [['1', 40]]));

    expect(summary).toStrictEqual({
      jsTotalBytes: 40,
      jsUsedBytes: 40,
      jsUnusedBytes: 0,
      jsUnusedPercent: 0,
    });
  });

  it('reports 0 percent instead of NaN without any JS', () => {
    const summary = summarizeCoverage(jsInput([], []));

    expect(summary).toStrictEqual({
      jsTotalBytes: 0,
      jsUsedBytes: 0,
      jsUnusedBytes: 0,
      jsUnusedPercent: 0,
    });
  });

  it('rounds the unused percent to two decimals', () => {
    const summary = summarizeCoverage(jsInput([
      script('1', [[{startOffset: 0, endOffset: 3, count: 1}, {startOffset: 2, endOffset: 3, count: 0}]]),
    ], [['1', 3]]));

    expect(summary).toStrictEqual({
      jsTotalBytes: 3,
      jsUsedBytes: 2,
      jsUnusedBytes: 1,
      jsUnusedPercent: 33.33,
    });
  });

  it('writes no JS keys when JS is disabled', () => {
    const summary = summarizeCoverage({
      ...jsInput([script('1', [[{startOffset: 0, endOffset: 10, count: 1}]])], [['1', 10]]),
      js: false,
    });

    expect(summary).toStrictEqual({});
  });

  it('counts the ranges of used rules as used and those of unused rules as unused', () => {
    const summary = summarizeCoverage(cssInput([
      {startOffset: 0, endOffset: 30, used: true},
      {startOffset: 40, endOffset: 50, used: false},
    ]));

    expect(summary).toStrictEqual({
      cssTotalBytes: 40,
      cssUsedBytes: 30,
      cssUnusedBytes: 10,
      cssUnusedPercent: 25,
    });
  });

  it('counts a rule nested in a used rule once, overlapping ranges merged', () => {
    const summary = summarizeCoverage(cssInput([
      {startOffset: 0, endOffset: 100, used: true},
      {startOffset: 20, endOffset: 40, used: true},
      {startOffset: 50, endOffset: 80, used: false},
      {startOffset: 120, endOffset: 160, used: false},
      {startOffset: 130, endOffset: 150, used: false},
    ]));

    expect(summary).toStrictEqual({
      cssTotalBytes: 140,
      cssUsedBytes: 100,
      cssUnusedBytes: 40,
      cssUnusedPercent: 28.57,
    });
  });

  it('reports 0 percent instead of NaN without any rule', () => {
    const summary = summarizeCoverage(cssInput([]));

    expect(summary).toStrictEqual({
      cssTotalBytes: 0,
      cssUsedBytes: 0,
      cssUnusedBytes: 0,
      cssUnusedPercent: 0,
    });
  });

  it('writes no CSS keys when CSS is disabled', () => {
    const summary = summarizeCoverage({
      ...jsInput([script('1', [[{startOffset: 0, endOffset: 10, count: 1}]])], [['1', 10]]),
      rules: [{startOffset: 0, endOffset: 10, used: false}],
    });

    expect(summary).toStrictEqual({
      jsTotalBytes: 10,
      jsUsedBytes: 10,
      jsUnusedBytes: 0,
      jsUnusedPercent: 0,
    });
  });

  it('writes both sides when JS and CSS are enabled', () => {
    const summary = summarizeCoverage({
      ...jsInput([script('1', [[{startOffset: 0, endOffset: 10, count: 1}]])], [['1', 10]]),
      css: true,
      rules: [{startOffset: 0, endOffset: 10, used: false}],
    });

    expect(summary).toStrictEqual({
      jsTotalBytes: 10,
      jsUsedBytes: 10,
      jsUnusedBytes: 0,
      jsUnusedPercent: 0,
      cssTotalBytes: 10,
      cssUsedBytes: 0,
      cssUnusedBytes: 10,
      cssUnusedPercent: 100,
    });
  });

  it('writes an empty summary when JS and CSS are disabled', () => {
    const summary = summarizeCoverage({
      ...jsInput([script('1', [[{startOffset: 0, endOffset: 10, count: 1}]])], [['1', 10]]),
      js: false,
      rules: [{startOffset: 0, endOffset: 10, used: true}],
    });

    expect(summary).toStrictEqual({});
  });
});
