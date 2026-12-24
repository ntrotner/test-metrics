/**
 * Name of an attached or detached element up to the end of its tag name, as `<div data-user="...">` or cut off
 */
export const elementName = /^(?:Detached )?<(?<tag>[^\s/>]*)/;
export const tagStart = /^[a-z]/i;
/**
 * An element whose tag name is no tag name
 */
export const unknownElement = '<?>';
/**
 * Internal V8 class such as `system / Context`, whose ` / ` separates no URL
 */
export const systemName = /^system \/ [\p{L}\p{N}_$.]+$/u;
/**
 * C++ class of the engine with its template arguments, as in `blink::HeapVectorBacking<blink::Node>`. The compiler wrote
 * it, not the page, and without quotes, slashes and equals signs it can hold neither an attribute nor a URL
 */
export const engineClassName = /^\w+::[\w:<>,*&() ]+$/;
/**
 * Separates a class from the URL of its page, as in `Window / https://...`
 */
export const urlSeparator = ' / ';
/**
 * Identifiers separated by single spaces with an optional qualifier, as in `HTMLDivElement (prototype)`
 */
export const readableName = /^[\p{L}\p{N}_$.]+(?: [\p{L}\p{N}_$.]+)*(?: \([^()/]*\))?$/u;
export const unreadableName = '[unreadable name]';
