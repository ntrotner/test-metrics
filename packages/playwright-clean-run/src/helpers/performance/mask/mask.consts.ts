import {
  defaultSecretPattern,
} from '@test-metrics/core';

/**
 * Stands for a part of a URL or a message that looks like an identifier or a token
 */
export const idPlaceholder = ':id';

/**
 * Labels of a masked host, which make its URL invalid
 */
export const idLabelPattern = /(?<=\/\/|\.):id(?=[.:/]|$)/g;

/**
 * Replaces such a label while the URL is parsed. It is masked as an identifier again; one of digits alone would be read as a part of an IPv4 address
 */
export const idLabelStandIn = '00000000x';

/**
 * Stands for a URL that cannot be parsed
 */
export const urlPlaceholder = '[url]';

/**
 * Stands for a secret value
 */
export const secretPlaceholder = '[masked]';

/**
 * Stands for a JSON web token
 */
export const jwtPlaceholder = '[jwt]';

/**
 * Stands for an email address
 */
export const emailPlaceholder = '[email]';

/**
 * Schemes whose host and path are kept, any other URL is reduced to its scheme
 */
export const pathSchemes: ReadonlySet<string> = new Set(['http:', 'https:', 'ws:', 'wss:']);

/**
 * Schemes tried for a URL that starts with `//`, as it takes the one of its page
 */
export const pageSchemes: readonly string[] = ['https:', 'http:'];

/**
 * How often a message is masked at most; one of real text settles after two or three
 */
export const maxPasses = 10;

/**
 * Trimmed from the end of a URL in a message, where it belongs to the sentence
 */
export const trailingPunctuation = ').,:;\'"';

// The patterns run over text of any size: a repetition is bounded, or cannot start again inside its own match. `\x60` is a backtick

const jwtSource = String.raw`(?<![\w-])eyJ[\w-]+(?:\.[\w-]*){1,4}`;
const emailSource = String.raw`(?<![\p{L}\p{N}._%+-])[\p{L}\p{N}._%+-]+(?:@|%40)[\p{L}\p{N}.-]+\.\p{L}[\p{L}\p{N}-]*`;

/**
 * A whole segment of digits, a run of hexadecimal digits (every UUID has one), a JWT, an email or `secretKey=value`
 */
export const idSegmentPattern = new RegExp(String.raw`^\d+$|[\da-f]{8}|${jwtSource}|${emailSource}|(?:${defaultSecretPattern.source})[^:=]{0,128}[:=]`, 'iu');

/**
 * Runs long enough for a token, which are one if they mix letters and digits
 */
export const longRunPattern = /[\w~+=-]{20,}/g;

/**
 * URLs in a masked message: `data:` and `blob:`, absolute, protocol-relative, and relative ones that start with `/`, `./` or `../`
 *
 * A quote ends a URL, so it never reaches into the next value of a JSON text; an escape like `\u0026` does not.
 * A relative one never starts after `=`, `+` or a word character, where a slash belongs to base64 or to `and/or`.
 * `data:id` is no URL but what is left of `data1234`.
 */
const urlCharacters = String.raw`(?:[^\s"'\x60<>\\]|\\(?!["'\x60]))`;
const urlSource = String.raw`(?<!\w)(?:data|blob):(?!id)[^\s"'\x60]+|[a-z][a-z\d+.-]{0,30}:\/\/${urlCharacters}*|(?<![\w=+\]:/])\/\/${urlCharacters}+|(?<![\w=+\]])(?:\.{1,2})?\/${urlCharacters}*`;

// From the quote that closes a value of a JSON text to the colon after the next key
const fieldBoundarySource = String.raw`\\{0,8}["'\x60]\s{0,8},\s{0,8}\\{0,8}["'\x60][\w.$-]{1,128}\\{0,8}["'\x60]\s{0,8}:`;
// What follows the colon after a host: a port or nothing, then the end of the URL
const portEndSource = String.raw`\d{0,5}(?:[\\"'\x60\)\]\}>,;.:]{0,8}(?:\s|$)|\\{0,8}["'\x60]\s{0,8}[,\]\}])`;
// A raw URL may hold what ends a masked one: a password anything but a slash, a query quotes and brackets.
// Without a colon before its first space, or with a port after it, an @ belongs to the text after the URL
const userinfoSource = String.raw`(?:(?:(?!${fieldBoundarySource})[^\s/?#])*@|(?:(?!${fieldBoundarySource})[^\s/?#:])*:(?!${portEndSource})(?:(?!${fieldBoundarySource})[^\r\n/?#])*@)?`;
const pathCharacters = String.raw`(?:[^\s"'\x60<>\\?#]|\\(?!["'\x60]))*`;
const relativeStartSource = String.raw`(?<![\w=+\]])(?:\.{1,2})?\/`;
const rawUrlSource = `(?:(?:[a-z][a-z\\d+.-]{0,30}:|(?<![\\w=+\\]:/]))\\/\\/${userinfoSource}|${relativeStartSource})${pathCharacters}`;
// The quote before a URL ends its query, unless the text goes on after it. One that opens a value inside the query hides where that is
const quotedQuerySource = String.raw`[?#](?:[=\{\[\(:,]\\{0,8}\1\S*|(?!\\{0,8}\1(?:[\s,;\)\]\}>.\\"'\x60]|$))\S)*`;

/**
 * Every URL of a raw message, whose query lasts until the next whitespace unless the URL is quoted
 */
export const urlPattern = new RegExp(String.raw`(?<!\w)(?:data|blob):(?!id)[^\s"'\x60]+|(?<=(["'\x60]))${rawUrlSource}(?:${quotedQuerySource})?|${rawUrlSource}(?:[?#]\S*)?`, 'giu');

/**
 * URLs up to the start of their query, which is the first group, and the first key of any other query
 */
export const queryStartPattern = new RegExp(String.raw`(?:[a-z][a-z\d+.-]{0,30}:\/\/|${relativeStartSource})[^\s?#]*([?#])?|([?#])[\w.~%[\]-]{1,128}=`, 'giu');

/**
 * Text from a query up to the next field of the JSON text around it. A bracket before that means the field may be one of the query
 */
export const queryFieldPattern = new RegExp(String.raw`^[^\{\[]*?(?=${fieldBoundarySource})`, 'i');

/**
 * Query without a key that ends at a whitespace, where only an ampersand can tell that it goes on
 */
export const keylessQueryPattern = /[?#][^\s=?#]+\s/;

/**
 * Ampersands that may separate two parameters of a query, also escaped in JSON
 */
export const parameterSeparatorPattern = /(?:&|\\u0026)(?=[^\s&])/gi;

/**
 * Ampersands before a parameter with a key, unlike the one of `R&D`
 */
export const keyedParameterSeparatorPattern = /(?:&|\\u0026)(?=[^\s&=]{1,128}=)/gi;

// The other patterns match a URL as their first group, which keeps it as `urlPattern` left it, and may match a key as their second

/**
 * Query of a path that `urlPattern` does not take for a URL, e.g. `api/login?code=1`
 */
export const leftoverQueryPattern = new RegExp(String.raw`(${urlSource})|[?#][\w.~%[\]-]{1,128}=\S*`, 'giu');

/**
 * JSON web tokens
 */
export const jwtPattern = new RegExp(`(${urlSource})|${jwtSource}`, 'giu');

/**
 * Credentials after the name of their HTTP authentication scheme
 */
export const credentialsPattern = new RegExp(String.raw`(${urlSource})|(?<![a-z])(?:(?:Bearer|Basic)(?:[\s:=]|%20)+)+["'\x60]?[^\s"'\x60,;]+`, 'giu');

/**
 * Email addresses
 */
export const emailPattern = new RegExp(`(${urlSource})|${emailSource}`, 'giu');

// A key is matched from its secret word on, what comes before it stays in the text either way
const keyRestSource = String.raw`[\w.$\])-]{0,64}`;
// The bracket closes a key like `headers['x-api-key']`
const separatorSource = String.raw`\\{0,8}["'\x60]?(?:\s*\])?\s*(?:=>|[:=]+|%3A|%3D)\s*`;

/**
 * Headers with several values, which only end with their line
 */
export const secretHeaderPattern = new RegExp(String.raw`(${urlSource})|((?:cookie|authorization)${keyRestSource})${separatorSource}[^\r\n]+`, 'giu');

// A password may hold a comma, a semicolon or an ampersand, so only what is surely the next field ends a value:
// a quoted key of a JSON text, or a parameter of a query
const nextFieldSource = String.raw`[,;]\s*\\{0,8}["'\x60][\w.$-]{1,128}\\{0,8}["'\x60]\s*:|&[\w.$-]{1,128}=`;
const valueSource = [
  // A value that is masked already
  String.raw`\[masked\]`,
  // Quoted in JSON that is quoted itself
  String.raw`\\{1,8}["'\x60](?:(?!\\{1,8}["'\x60])[\s\S])*(?:\\{1,8}["'\x60])?`,
  // Quoted, an unterminated one lasts until the end
  String.raw`"(?:[^"\\]|\\[\s\S])*"?`,
  String.raw`'(?:[^'\\]|\\[\s\S])*'?`,
  String.raw`\x60(?:[^\x60\\]|\\[\s\S])*\x60?`,
  // An object or a list, but no placeholder
  String.raw`(?:\{|\[(?!(?:jwt|email|url)\]))[^\r\n]*`,
  String.raw`(?:(?:Bearer|Basic|Digest|Negotiate|Token|ApiKey)\s+)?(?:(?!${nextFieldSource})\S)+`,
].join('|');

/**
 * Values of keys whose name holds a secret word, quoted or not
 */
export const secretValuePattern = new RegExp(String.raw`(${urlSource})|((?:${defaultSecretPattern.source})${keyRestSource})${separatorSource}(?:${valueSource})`, 'giu');

/**
 * Runs long enough for a base64 text, which are one if they have a plus sign or padding
 */
export const base64Pattern = new RegExp(String.raw`(${urlSource})|[\w+/-]{20,}={0,2}`, 'giu');

/**
 * Long runs outside of URLs
 */
export const longRunInTextPattern = new RegExp(`(${urlSource})|${longRunPattern.source}`, 'giu');

/**
 * UUIDs, whatever they consist of
 */
export const uuidPattern = new RegExp(String.raw`(${urlSource})|[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}`, 'giu');

/**
 * Shorter identifiers: hexadecimal digits, then what is left of decimal ones
 */
export const shortIdPattern = new RegExp(String.raw`(${urlSource})|[\da-f]{8,}|\d{4,}`, 'giu');
