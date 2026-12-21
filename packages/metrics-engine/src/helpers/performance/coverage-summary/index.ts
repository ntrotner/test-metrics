export {
  pageScripts,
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
} from './coverage-summary.consts';
export type {
  CoverageSummaryInput,
  RuleUsage,
  ScriptCoverage,
} from './coverage-summary.interfaces';
