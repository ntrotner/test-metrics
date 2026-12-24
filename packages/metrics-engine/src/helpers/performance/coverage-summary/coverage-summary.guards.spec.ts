import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  isPreciseCoverageResult,
  isRuleUsageResult,
  isScriptSourceResult,
  isStyleSheetAddedEvent,
  isStyleSheetRemovedEvent,
  isStyleSheetTextResult,
} from './coverage-summary.guards';

const script = {
  scriptId: '7',
  url: 'https://coverage.example/app.js',
  functions: [
    {
      functionName: '',
      isBlockCoverage: true,
      ranges: [{startOffset: 0, endOffset: 120, count: 1}, {startOffset: 40, endOffset: 80, count: 0}],
    },
  ],
};

const rule = {
  styleSheetId: '3',
  startOffset: 0,
  endOffset: 24,
  used: true,
};

describe('coverage summary guards', () => {
  it('accepts a precise coverage result with extra protocol fields', () => {
    expect(isPreciseCoverageResult({result: [script, {...script, scriptId: '8', functions: []}], timestamp: 12.5})).toBe(true);
  });

  it('rejects a precise coverage result that is missing or has wrong field types', () => {
    expect([
      null,
      'result',
      {},
      {result: {}},
      {result: [{...script, scriptId: 7}]},
      {result: [{...script, url: undefined}]},
      {result: [{...script, functions: [{ranges: [{startOffset: 0, endOffset: 1, count: '1'}]}]}]},
    ].map(response => isPreciseCoverageResult(response))).toStrictEqual([false, false, false, false, false, false, false]);
  });

  it('rejects the whole precise coverage result when one element in the middle is malformed', () => {
    expect(isPreciseCoverageResult({result: [script, {...script, functions: [{ranges: null}]}, script]})).toBe(false);
  });

  it('rejects coverage ranges with negative, non-finite or reversed offsets', () => {
    const withRange = (range: Record<string, number>): unknown => ({result: [{...script, functions: [{ranges: [range]}]}]});
    expect([
      {startOffset: -1, endOffset: 10, count: 1},
      {startOffset: 0, endOffset: Number.NaN, count: 1},
      {startOffset: 0, endOffset: Number.POSITIVE_INFINITY, count: 1},
      {startOffset: 20, endOffset: 10, count: 1},
      {startOffset: 0, endOffset: 10, count: -1},
      {startOffset: 5, endOffset: 5, count: 0},
    ].map(range => isPreciseCoverageResult(withRange(range)))).toStrictEqual([false, false, false, false, false, true]);
  });

  it('accepts a rule usage result, also an empty one', () => {
    expect([
      {
        ruleUsage: [rule, {
          ...rule, startOffset: 30, endOffset: 50, used: false,
        }],
      },
      {ruleUsage: []},
    ].map(response => isRuleUsageResult(response))).toStrictEqual([true, true]);
  });

  it('rejects a rule usage result that is missing, malformed in the middle or has bad offsets', () => {
    expect([
      null,
      {ruleUsage: null},
      {ruleUsage: [rule, {...rule, used: 'yes'}, rule]},
      {ruleUsage: [rule, null, rule]},
      {ruleUsage: [{...rule, startOffset: -2}]},
      {ruleUsage: [{...rule, endOffset: Number.NaN}]},
      {ruleUsage: [{...rule, startOffset: 30, endOffset: 10}]},
      {ruleUsage: [{...rule, styleSheetId: 3}]},
    ].map(response => isRuleUsageResult(response))).toStrictEqual([false, false, false, false, false, false, false, false]);
  });

  it('accepts a script source result, also an empty source or one with bytecode', () => {
    expect([
      {scriptSource: 'function run() {}'},
      {scriptSource: ''},
      {scriptSource: '', bytecode: 'AGFzbQ=='},
    ].map(response => isScriptSourceResult(response))).toStrictEqual([true, true, true]);
  });

  it('rejects a script source result that is missing or not a string', () => {
    expect([
      null,
      {},
      {scriptSource: 42},
      {scriptSource: null},
      ['function run() {}'],
    ].map(response => isScriptSourceResult(response))).toStrictEqual([false, false, false, false, false]);
  });

  it('accepts a stylesheet text result, also an empty one, and rejects one without text', () => {
    expect([
      {text: '.used { color: red; }'},
      {text: ''},
      null,
      {},
      {text: 79},
    ].map(response => isStyleSheetTextResult(response))).toStrictEqual([true, true, false, false, false]);
  });

  it('accepts a stylesheet added event with extra header fields and rejects one without id or origin', () => {
    const header = {
      styleSheetId: '3', origin: 'regular', title: 'app.css', length: 79,
    };

    expect([
      {header},
      null,
      {},
      {header: null},
      {header: {...header, styleSheetId: 3}},
      {header: {styleSheetId: '3'}},
    ].map(event => isStyleSheetAddedEvent(event))).toStrictEqual([true, false, false, false, false, false]);
  });

  it('accepts a stylesheet removed event and rejects one without id', () => {
    expect([
      {styleSheetId: '3'},
      null,
      {},
      {styleSheetId: 3},
    ].map(event => isStyleSheetRemovedEvent(event))).toStrictEqual([true, false, false, false]);
  });
});
