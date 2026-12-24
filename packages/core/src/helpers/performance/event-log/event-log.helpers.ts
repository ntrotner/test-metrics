import {
  md5,
} from '../../platform/hash';
import {
  eventFieldSeparator,
  eventKindSeparator,
  eventSignatureSeparator,
  maxEventTextLength,
  truncationMarker,
} from './event-log.consts';
import {
  type CompiledEventLogRule,
  type EventLogEntry,
  type EventLogEntryInput,
  type EventLogRule,
} from './event-log.interfaces';

/**
 * Compiles the rules once into global RegExps: a string matches literally, a RegExp keeps its flags plus `g`, without touching the caller's object; a pattern of another type throws
 *
 * @param rules replacements from the options, in the order they run
 */
export function compileEventLogRules(rules: readonly EventLogRule[]): CompiledEventLogRule[] {
  return rules.map(({pattern, replacement}) => ({pattern: compileEventLogPattern(pattern), replacement}));
}

/**
 * Global RegExp of one pattern; throws for anything else than a string or RegExp, which only an untyped config can pass
 *
 * @param pattern pattern of a rule
 */
function compileEventLogPattern(pattern: string | RegExp): RegExp {
  if (typeof pattern === 'string') {
    return new RegExp(pattern.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`), 'g');
  }

  if (pattern instanceof RegExp) {
    return new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`);
  }

  throw new Error(`eventLog normalize pattern must be a string or a RegExp, got ${typeof pattern}`);
}

/**
 * Applies the rules in order, collapses whitespace and truncates to `maxEventTextLength` with the marker inside the cap, never between the halves of a surrogate pair
 *
 * @param text raw text of an event
 * @param rules compiled by `compileEventLogRules`
 */
export function normalizeEventText(text: string, rules: readonly CompiledEventLogRule[] = []): string {
  let replaced = text;
  for (const rule of rules) {
    replaced = replaced.replace(rule.pattern, rule.replacement);
  }

  const normalized = replaced.replaceAll(/\s+/g, ' ').trim();
  if (normalized.length <= maxEventTextLength) {
    return normalized;
  }

  const kept = normalized.slice(0, maxEventTextLength - truncationMarker.length);
  return `${kept.replace(/[\uD800-\uDBFF]$/, '')}${truncationMarker}`;
}

/**
 * Md5 of the sequence, one `kind:text` line per entry, so a changed order or text changes it; the empty sequence hashes the empty string
 *
 * @param entries normalised entries in arrival order
 */
export function computeEventLogSignature(entries: readonly EventLogEntry[]): string {
  return md5(entries.map(entry => `${entry.kind}${eventKindSeparator}${entry.text}`).join(eventSignatureSeparator));
}

/**
 * Cuts the URL at the first `?` or `#`, as query and hash often hold volatile values; works on any string and never throws
 *
 * @param url URL as reported by the browser, possibly invalid
 */
export function normalizeEventUrl(url: string): string {
  const end = url.search(/[?#]/);
  return end === -1 ? url : url.slice(0, end);
}

/**
 * Raw text of an event before normalisation; an error prefers the first line of its description, as its text is often just `Uncaught`
 *
 * @param input fields of the event
 */
function describeEvent(input: EventLogEntryInput): string {
  switch (input.kind) {
    case 'console': {
      return `${input.type}${eventKindSeparator}${input.args.join(eventFieldSeparator)}`;
    }

    case 'error': {
      const firstLine = (input.description ?? '').split('\n', 1)[0] ?? '';
      return firstLine === '' ? input.text : firstLine;
    }

    case 'navigation': {
      return normalizeEventUrl(input.url);
    }

    case 'request': {
      return `${input.method}${eventFieldSeparator}${normalizeEventUrl(input.url)}`;
    }
  }
}

/**
 * Builds the normalised entry of an event, keeping only its kind and stable text
 *
 * @param input fields of the event, one shape per kind
 * @param rules compiled by `compileEventLogRules`, applied before truncation
 */
export function createEventLogEntry(input: EventLogEntryInput, rules: readonly CompiledEventLogRule[] = []): EventLogEntry {
  return {kind: input.kind, text: normalizeEventText(describeEvent(input), rules)};
}
