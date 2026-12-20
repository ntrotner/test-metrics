import {
  type BidiBrowsingContext,
  type BidiBrowsingContextTree,
} from './firefox.interfaces';

/**
 * Whether a value describes a browsing context, as listed by `browsingContext.getTree` or sent with its events
 *
 * @param value params of a browsing context event or an entry of the tree
 */
export function isBidiBrowsingContext(value: unknown): value is BidiBrowsingContext {
  return typeof value === 'object' && value !== null && 'context' in value && typeof value.context === 'string'
    && 'url' in value && typeof value.url === 'string';
}

/**
 * Whether the result of `browsingContext.getTree` lists its contexts
 *
 * @param value result of the command
 */
export function isBidiBrowsingContextTree(value: unknown): value is BidiBrowsingContextTree {
  return typeof value === 'object' && value !== null && 'contexts' in value && Array.isArray(value.contexts);
}
