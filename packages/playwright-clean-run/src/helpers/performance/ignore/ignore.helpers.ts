import {
  inspect,
} from 'node:util';
import {
  distinctEntries,
  type CleanRunEntry,
} from '../clean-run-entry';
import {
  listSubjects,
  probes,
} from './ignore.consts';
import {
  type IgnoreEntries,
  type IgnoreList,
  type IgnorePattern,
  type IgnoreRules,
} from './ignore.interfaces';

/**
 * Whether a text contains a pattern. `search` neither reads nor changes the `lastIndex` of a pattern with the flag `g` or `y`.
 *
 * @param text masked text or URL
 * @param pattern pattern of the list for this text
 */
function matches(text: string, pattern: IgnorePattern): boolean {
  return typeof pattern === 'string' ? text.includes(pattern) : text.search(pattern) !== -1;
}

/**
 * Checks a list at runtime, as a config in JavaScript has no types, and copies it
 *
 * @param list name of the list, for the errors
 * @param patterns patterns as the user wrote them
 */
function compileList(list: IgnoreList, patterns: unknown): IgnorePattern[] {
  if (!Array.isArray(patterns)) {
    throw new TypeError(`\`ignore.${list}\` of \`cleanRun\` has to be an array of strings and RegExps`);
  }

  return patterns.map((pattern: unknown) => {
    const name = `The pattern ${inspect(pattern)} in \`ignore.${list}\` of \`cleanRun\``;
    if (typeof pattern !== 'string' && !(pattern instanceof RegExp)) {
      throw new TypeError(`${name} is neither a string nor a RegExp`);
    }

    if (probes[list].every(probe => matches(probe, pattern))) {
      throw new Error(`${name} matches every ${listSubjects[list]}. Name what to ignore, or set \`cleanRun: false\` to turn the check off.`);
    }

    return pattern;
  });
}

/**
 * Prepares the rules of a test
 *
 * @param rules rules as the user wrote them, none ignore nothing
 * @throws if a pattern would ignore everything or is neither a string nor a `RegExp`
 */
export function compileIgnoreRules(rules: IgnoreRules = {}): IgnoreEntries {
  const {url: urls = [], message: messages = []} = rules;
  const urlPatterns = compileList('url', urls);
  const messagePatterns = compileList('message', messages);
  const isIgnored = ({text, url}: CleanRunEntry): boolean => url === undefined
    ? messagePatterns.some(pattern => matches(text, pattern))
    : urlPatterns.some(pattern => matches(url, pattern));
  return entries => ({
    kept: entries.filter(entry => !isIgnored(entry)),
    ignoredCount: distinctEntries(entries.filter(entry => isIgnored(entry))).length,
  });
}
