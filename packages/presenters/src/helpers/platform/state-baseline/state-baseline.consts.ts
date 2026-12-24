/**
 * Format version of the baseline file
 */
export const stateBaselineVersion = 1;

/**
 * Environment variable that rewrites the baseline when it is `1`
 */
export const updateStateBaselineVariable = 'UPDATE_STATE_BASELINE';

/**
 * Spaces per indentation level of the baseline file, so diffs of the committed file stay readable
 */
export const stateBaselineIndent = 2;

/**
 * Keys that would reach the prototype of a record built from the parsed baseline
 */
export const prototypePollutionKeys: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);
