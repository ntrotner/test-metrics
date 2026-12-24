/**
 * Node types whose objects belong to a class; the others, such as strings and closures, are engine data or parts of one
 */
export const countedTypes: ReadonlySet<string> = new Set(['object', 'native']);

/**
 * Native objects of the browser itself, by their exact raw name, which pile up on a page that leaks nothing.
 * Names of C++ classes and V8 internals are listed one by one, as a pattern would also hide a leak in any other of them
 */
export const excludedNatives: ReadonlySet<string> = new Set([
  // Internals of Blink without a class of the page, created along with whatever the page does
  'InternalNode',
  // The performance timeline buffers an entry per input event, so every click of a flow adds some
  'PerformanceEventTiming',
  // The performance timeline buffers an entry per loaded resource, so every fetch of a flow adds one
  'PerformanceResourceTiming',
  // The performance timeline buffers an entry per frame that took over 50 ms, which a busy machine adds to any flow
  'PerformanceLongAnimationFrameTiming',
  // The performance timeline keeps the paints of the page, which may happen after the first snapshot
  'PerformancePaintTiming',
  // The performance timeline keeps an entry per larger element painted, which depends on when the page paints
  'LargestContentfulPaint',
  // The same for the paints that follow an interaction, so every click of a flow may add one
  'InteractionContentfulPaint',
  // The performance timeline buffers an entry per layout shift, so a flow that moves the content of the page adds some
  'LayoutShift',
  // The elements that moved in such an entry
  'LayoutShiftAttribution',
  // Chromium 161 and other new versions list the following by name instead of as `InternalNode`.
  // The undo history of a text field keeps a step per edit, so every `fill()` or key press adds one
  'blink::UndoStep',
  // The edits an undo step consists of: replaced, typed and deleted text, and the list that holds them
  'blink::SetCharacterDataCommand',
  'blink::InsertIntoTextNodeCommand',
  'blink::DeleteFromTextNodeCommand',
  'blink::HeapVectorBacking<cppgc::internal::BasicMember<blink::SimpleEditCommand, cppgc::internal::StrongMemberTag, cppgc::internal::DijkstraWriteBarrierPolicy>>',
  // The network inspector that Playwright turns on keeps an entry per request, so every fetch of a flow adds one
  'blink::NetworkResourcesData::ResourceData',
  // Styles Blink has computed and shares between elements, which it adds and drops as elements appear
  'blink::ComputedStyle',
  // Lists of weak references V8 keeps for itself, which grow with the scripts and handles of Playwright
  'system / WeakArrayList',
  // Storage of the further properties of an object, which is counted by its own class; V8 allocates some of its own
  'system / PropertyArray',
  // Compiled regular expressions, also those of Playwright's selectors, which V8 compiles again when they get hot
  'system / RegExpDataWrapper',
]);

/**
 * Natives that count unless nothing but the named excluded native holds them, as a page can create and keep them too
 */
export const excludedNativesByHolder: ReadonlyMap<string, string> = new Map([
  // Where an element was before and after a layout shift
  ['DOMRectReadOnly', 'LayoutShiftAttribution'],
]);

/**
 * Says nothing about the content, as the parser's own messages quote it
 */
export const unreadableSnapshotMessage = 'heap snapshot is missing, truncated or not parsable';

export const detachedNodesName = 'detached DOM nodes';

/**
 * Decimals of the growth per repetition, which is rarely a whole number
 */
export const growthDecimals = 2;
