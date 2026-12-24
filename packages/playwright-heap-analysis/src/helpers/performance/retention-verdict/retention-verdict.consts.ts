/**
 * Node types whose objects belong to a class; the others, such as strings and closures, are engine data or parts of one
 */
export const countedTypes: ReadonlySet<string> = new Set(['object', 'native']);

/**
 * Native objects of the browser itself, by their exact raw name, which pile up on a page that leaks nothing
 */
export const excludedNatives: ReadonlySet<string> = new Set([
  // Internals of Blink without a class of the page, created along with whatever the page does
  'InternalNode',
  // The performance timeline buffers an entry per input event, so every click of a flow adds some
  'PerformanceEventTiming',
  // The performance timeline buffers an entry per loaded resource, so every fetch of a flow adds one
  'PerformanceResourceTiming',
  // The performance timeline keeps the paints of the page, which may happen after the first snapshot
  'PerformancePaintTiming',
  // The performance timeline keeps an entry per larger element painted, which depends on when the page paints
  'LargestContentfulPaint',
  // The same for the paints that follow an interaction, so every click of a flow may add one
  'InteractionContentfulPaint',
]);

/**
 * Native objects named after a C++ class (`blink::UndoStep`) or a V8 internal (`system / WeakArrayList`), as newer
 * versions of Chromium list them instead of `InternalNode`. Elements start with `<` and classes of the DOM have no `::`
 */
export const engineNative = /^(?:\w+::|system \/ )/;

/**
 * Says nothing about the content, as the parser's own messages quote it
 */
export const unreadableSnapshotMessage = 'heap snapshot is missing, truncated or not parsable';

export const detachedNodesName = 'detached DOM nodes';

/**
 * Decimals of the growth per repetition, which is rarely a whole number
 */
export const growthDecimals = 2;
