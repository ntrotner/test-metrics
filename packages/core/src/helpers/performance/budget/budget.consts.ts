import {
  type NamedAggregate,
} from './budget.interfaces';

/**
 * Aggregates that are no percentile
 */
export const namedAggregates = {
  median: true,
  mean: true,
  min: true,
  max: true,
} satisfies Record<NamedAggregate, true>;

/**
 * Replacements in the message of a GitHub Actions workflow command, `%` first so the escapes are not encoded again
 */
export const githubAnnotationDataEscapes: ReadonlyArray<readonly [string, string]> = [
  ['%', '%25'],
  ['\r', '%0D'],
  ['\n', '%0A'],
];

/**
 * Replacements in a property of a GitHub Actions workflow command, where `:` ends the properties and `,` separates them
 */
export const githubAnnotationPropertyEscapes: ReadonlyArray<readonly [string, string]> = [
  ...githubAnnotationDataEscapes,
  [':', '%3A'],
  [',', '%2C'],
];
