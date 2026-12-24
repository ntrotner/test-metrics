/**
 * Value of `detachedness` for DOM nodes that are not attached to the document
 */
export const detachedValue = 2;

/**
 * Types whose name is the name of the class
 */
export const namedTypes = new Set(['object', 'native']);

/**
 * Classes a heap diff lists, the ones that grew the most
 */
export const defaultTopClasses = 20;

/**
 * Edges that do not keep their target alive
 */
export const weakEdgeType = 'weak';

/**
 * V8 objects that hold a boilerplate per literal of the source code. The engine creates them while code warms up,
 * e.g. in the injected script of Playwright, so what only they hold grows without a leak of the page
 */
export const allocationSiteName = 'system / AllocationSite';
