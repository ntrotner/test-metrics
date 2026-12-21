export {
  summarizeCoverage,
} from './coverage-summary.helpers';
export {
  isPreciseCoverageResult,
  isRuleUsageResult,
  isScriptSourceResult,
  isStyleSheetAddedEvent,
  isStyleSheetRemovedEvent,
  isStyleSheetTextResult,
} from './coverage-summary.guards';
export {
  pageStyleSheetOrigin,
  skippedScriptUrlPrefixes,
} from './coverage-summary.consts';
export type {
  RuleUsage,
  ScriptCoverage,
} from './coverage-summary.interfaces';
