import {
  defaultMaxDepth,
  defaultMaxPaths,
  pathSeparator,
} from './flatten-state.consts';
import {
  isStateContainer,
} from './flatten-state.guards';
import {
  type FlattenStateLimits,
  type StateNode,
} from './flatten-state.interfaces';

function resolveLimit(limit: number, fallback: number): number {
  return Number.isInteger(limit) && limit > 0 ? limit : fallback;
}

function leafText(value: unknown): string | undefined {
  switch (typeof value) {
    case 'string': {
      return value;
    }

    case 'number':
    case 'bigint':
    case 'boolean': {
      return String(value);
    }

    case 'object': {
      return value === null ? 'null' : undefined;
    }

    case 'undefined':
    case 'function':
    case 'symbol': {
      return undefined;
    }
  }
}

function * walkNode(node: StateNode, maxDepth: number): Generator<[string, string]> {
  const {value, path, depth, ancestors} = node;
  if (!isStateContainer(value)) {
    const text = leafText(value);
    if (text !== undefined) {
      yield [path, text];
    }

    return;
  }

  if (ancestors.includes(value)) {
    return;
  }

  const children = Object.entries(value);
  if (children.length === 0 && depth > 0) {
    yield [path, Array.isArray(value) ? '[]' : '{}'];
    return;
  }

  if (depth >= maxDepth) {
    return;
  }

  for (const [key, child] of children) {
    yield * walkNode({
      value: child,
      path: depth === 0 ? key : `${path}${pathSeparator}${key}`,
      depth: depth + 1,
      ancestors: [...ancestors, value],
    }, maxDepth);
  }
}

/**
 * Flatten a JSON-like state into one string per leaf path, segments joined by dots and arrays by index
 * (`items.0.id`). Null becomes `'null'`, an empty object `'{}'` and an empty array `'[]'`, while undefined,
 * functions and symbols are skipped. Leaves beyond `maxPaths` and containers deeper than `maxDepth` are
 * dropped in insertion order, a cycle is not followed, and a root that is not an object yields no paths.
 *
 * @param value state taken by value from the page
 * @param limits caps on the paths and their depth
 */
export function flattenState(value: unknown, limits: FlattenStateLimits): Record<string, string> {
  if (!isStateContainer(value)) {
    return {};
  }

  const maxPaths = resolveLimit(limits.maxPaths, defaultMaxPaths);
  const maxDepth = resolveLimit(limits.maxDepth, defaultMaxDepth);
  const entries: Array<[string, string]> = [];
  for (const entry of walkNode({
    value, path: '', depth: 0, ancestors: [],
  }, maxDepth)) {
    if (entries.length >= maxPaths) {
      break;
    }

    entries.push(entry);
  }

  return Object.fromEntries(entries);
}
