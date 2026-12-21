import {
  type CoverageRange,
  type FunctionCoverage,
  type OffsetRange,
  type PreciseCoverageResult,
  type RuleUsage,
  type RuleUsageResult,
  type ScriptCoverage,
  type ScriptSourceResult,
  type StyleSheetAddedEvent,
  type StyleSheetRemovedEvent,
  type StyleSheetTextResult,
} from './coverage-summary.interfaces';

/**
 * Whether a protocol value is an object of named fields, but no array
 *
 * @param value protocol value
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Whether a protocol value is a list whose every element passes the guard, so one malformed element rejects the list
 *
 * @param value protocol value
 * @param isElement guard of one element
 */
function isListOf<Element>(value: unknown, isElement: (element: unknown) => element is Element): value is Element[] {
  return Array.isArray(value) && value.every(element => isElement(element));
}

/**
 * Whether a protocol value is a count or offset a summary can add up, as NaN, infinity or a negative value would
 * poison every sum it enters
 *
 * @param value protocol value
 */
function isNonNegativeNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

/**
 * Whether a protocol value has offsets that span a range of characters, which may be empty but never reversed
 *
 * @param range protocol value
 */
function isOffsetRange(range: Record<string, unknown>): range is Record<string, unknown> & OffsetRange {
  return isNonNegativeNumber(range['startOffset'])
    && isNonNegativeNumber(range['endOffset'])
    && range['endOffset'] >= range['startOffset'];
}

/**
 * Whether a protocol value is a covered range
 *
 * @param range protocol value
 */
function isCoverageRange(range: unknown): range is CoverageRange {
  return isRecord(range) && isOffsetRange(range) && isNonNegativeNumber(range['count']);
}

/**
 * Whether a protocol value is a covered function with its ranges
 *
 * @param coverage protocol value
 */
function isFunctionCoverage(coverage: unknown): coverage is FunctionCoverage {
  return isRecord(coverage) && isListOf(coverage['ranges'], isCoverageRange);
}

/**
 * Whether a protocol value is the coverage of one script
 *
 * @param coverage protocol value
 */
function isScriptCoverage(coverage: unknown): coverage is ScriptCoverage {
  return isRecord(coverage)
    && typeof coverage['scriptId'] === 'string'
    && typeof coverage['url'] === 'string'
    && isListOf(coverage['functions'], isFunctionCoverage);
}

/**
 * Whether a response of `Profiler.takePreciseCoverage` can be summarized; one malformed script, function or range
 * rejects the whole response, so a summary never counts part of it
 *
 * @param response response of the protocol call
 */
export function isPreciseCoverageResult(response: unknown): response is PreciseCoverageResult {
  return isRecord(response) && isListOf(response['result'], isScriptCoverage);
}

/**
 * Whether a protocol value is the usage of one CSS rule
 *
 * @param rule protocol value
 */
function isRuleUsage(rule: unknown): rule is RuleUsage {
  return isRecord(rule)
    && typeof rule['styleSheetId'] === 'string'
    && isOffsetRange(rule)
    && typeof rule['used'] === 'boolean';
}

/**
 * Whether a response of `CSS.stopRuleUsageTracking` can be summarized; one malformed rule rejects the whole response
 *
 * @param response response of the protocol call
 */
export function isRuleUsageResult(response: unknown): response is RuleUsageResult {
  return isRecord(response) && isListOf(response['ruleUsage'], isRuleUsage);
}

/**
 * Whether a response of `Debugger.getScriptSource` carries the source, whose length sizes the script
 *
 * @param response response of the protocol call
 */
export function isScriptSourceResult(response: unknown): response is ScriptSourceResult {
  return isRecord(response) && typeof response['scriptSource'] === 'string';
}

/**
 * Whether a response of `CSS.getStyleSheetText` carries the text, whose length sizes the stylesheet
 *
 * @param response response of the protocol call
 */
export function isStyleSheetTextResult(response: unknown): response is StyleSheetTextResult {
  return isRecord(response) && typeof response['text'] === 'string';
}

/**
 * Whether a protocol event announces a stylesheet with its id and origin
 *
 * @param event parameters of `CSS.styleSheetAdded`
 */
export function isStyleSheetAddedEvent(event: unknown): event is StyleSheetAddedEvent {
  return isRecord(event)
    && isRecord(event['header'])
    && typeof event['header']['styleSheetId'] === 'string'
    && typeof event['header']['origin'] === 'string';
}

/**
 * Whether a protocol event names the stylesheet it removes
 *
 * @param event parameters of `CSS.styleSheetRemoved`
 */
export function isStyleSheetRemovedEvent(event: unknown): event is StyleSheetRemovedEvent {
  return isRecord(event) && typeof event['styleSheetId'] === 'string';
}
