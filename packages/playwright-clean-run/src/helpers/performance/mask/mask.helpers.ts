import {
  isIP,
} from 'node:net';
import {
  normalizeEventUrl,
} from '@test-metrics/core';
import {
  base64Pattern,
  credentialsPattern,
  emailPattern,
  emailPlaceholder,
  idLabelPattern,
  idLabelStandIn,
  idPlaceholder,
  idSegmentPattern,
  jwtPattern,
  jwtPlaceholder,
  keyedParameterSeparatorPattern,
  keylessQueryPattern,
  leftoverQueryPattern,
  longRunInTextPattern,
  longRunPattern,
  maxPasses,
  pageSchemes,
  parameterSeparatorPattern,
  pathSchemes,
  queryFieldPattern,
  queryStartPattern,
  secretHeaderPattern,
  secretPlaceholder,
  secretValuePattern,
  shortIdPattern,
  trailingPunctuation,
  urlPattern,
  urlPlaceholder,
  uuidPattern,
} from './mask.consts';

/**
 * Whether a run of characters mixes letters and digits like a token, unlike a long word
 *
 * @param run match of `longRunPattern`
 */
function hasLettersAndDigits(run: string): boolean {
  return /[a-z]/i.test(run) && /\d/.test(run);
}

/**
 * Replaces a segment that may identify somebody or something, or grant access
 *
 * @param segment segment of a path as in the URL
 */
function maskSegment(segment: string): string {
  let decoded: string;
  try {
    decoded = decodeURIComponent(segment);
  } catch {
    // What cannot be decoded cannot be judged, so it is masked
    return idPlaceholder;
  }

  const isId = idSegmentPattern.test(decoded) || (decoded.match(longRunPattern) ?? []).some(run => hasLettersAndDigits(run));
  return isId ? idPlaceholder : segment;
}

/**
 * Masks a path, without its query and hash
 *
 * @param path path that may end with a query and hash
 */
function maskPath(path: string): string {
  return normalizeEventUrl(path).split('/').map(segment => maskSegment(segment)).join('/');
}

/**
 * Masks a URL without a scheme that names a host
 *
 * @param url URL that starts with `//`
 * @param appOrigins origins of the tested app
 */
function maskProtocolRelativeUrl(url: string, appOrigins: readonly string[]): string {
  const masked = pageSchemes.map(scheme => maskUrl(`${scheme}${url}`, appOrigins));
  const path = masked.find(candidate => candidate.startsWith('/'));
  return path ?? (masked[0] ?? urlPlaceholder).replace(/^https:/, '');
}

/**
 * Reduces a URL to what is stable and safe to commit: origin and path, whose identifiers and tokens become `:id`.
 * Never throws, and changes nothing when it masks its own result.
 *
 * @param url URL as reported by the browser, possibly relative or invalid
 * @param appOrigins origins of the tested app, whose URLs become a path, as host and port differ between environments
 */
export function maskUrl(url: string, appOrigins: readonly string[]): string {
  if (url.startsWith('//')) {
    return maskProtocolRelativeUrl(url, appOrigins);
  }

  if (/^\.{0,2}\//.test(url)) {
    return maskPath(url);
  }

  if (!URL.canParse(url)) {
    return urlPlaceholder;
  }

  const {protocol, host, origin, pathname} = new URL(url);
  if (!pathSchemes.has(protocol)) {
    return protocol;
  }

  const path = maskPath(pathname);
  // Two slashes at the start of a path alone would make its first segment a host
  return appOrigins.includes(origin) ? path.replace(/^\/+/, '/') : `${protocol}//${host}${path}`;
}

/**
 * Masks the name of a host label by label, but keeps an IP address whole, as its numbers are no identifiers
 *
 * @param hostname host without its port, an IPv6 address in brackets
 */
function maskHostname(hostname: string): string {
  const isAddress = hostname.startsWith('[') || isIP(hostname) !== 0;
  return isAddress ? hostname : hostname.split('.').map(label => maskSegment(label)).join('.');
}

/**
 * Reduces a URL to its scheme, host and port, whose labels that look like an identifier or a token become `:id`.
 * Never throws, and changes nothing when it masks its own result.
 *
 * @param url URL as reported by the browser, possibly invalid
 */
export function maskOrigin(url: string): string {
  const parsable = url.replaceAll(idLabelPattern, idLabelStandIn);
  if (!URL.canParse(parsable)) {
    return urlPlaceholder;
  }

  const {protocol, hostname, port} = new URL(parsable);
  if (!pathSchemes.has(protocol)) {
    return protocol;
  }

  return `${protocol}//${maskHostname(hostname)}${port === '' ? '' : `:${port}`}`;
}

/**
 * Splits a match into what it is about and the punctuation of the sentence after it
 *
 * @param match URL or query found in a message
 */
function splitPunctuation(match: string): [string, string] {
  let end = match.length;
  while (end > 0 && trailingPunctuation.includes(match.charAt(end - 1))) {
    end--;
  }

  return [match.slice(0, end), match.slice(end)];
}

/**
 * Drops all parameters of a query but the last, as an unescaped space in one of them would end the URL too early.
 * The ampersand shows that the query goes on; several queries in a line are taken for one, unless a JSON field starts between them.
 *
 * @param line single line of the raw text
 */
function joinQueries(line: string): string {
  let joined = '';
  let position = 0;
  for (const match of line.matchAll(queryStartPattern)) {
    const [start, urlQuery, otherQuery] = match;
    const queryIndex = match.index + start.length - 1;
    if ((urlQuery ?? otherQuery) === undefined || queryIndex < position) {
      continue;
    }

    const rest = line.slice(queryIndex);
    const [query] = queryFieldPattern.exec(rest) ?? [rest];
    const separatorPattern = keylessQueryPattern.test(query) ? parameterSeparatorPattern : keyedParameterSeparatorPattern;
    const separator = [...query.matchAll(separatorPattern)].at(-1);
    const lastParameter = separator === undefined ? query.slice(1) : query.slice(separator.index + separator[0].length);
    joined += line.slice(position, queryIndex) + query.slice(0, 1) + lastParameter;
    position = queryIndex + query.length;
  }

  return joined + line.slice(position);
}

/**
 * Masks a URL found in a message and keeps the punctuation of the sentence after it
 *
 * @param match match of `urlPattern`
 * @param appOrigins origins of the tested app
 */
function maskUrlInText(match: string, appOrigins: readonly string[]): string {
  const [opaqueScheme] = /^(?:data|blob):/i.exec(match) ?? [];
  if (opaqueScheme !== undefined) {
    return opaqueScheme;
  }

  const [url, punctuation] = splitPunctuation(match);
  return url === '' ? match : `${maskUrl(url, appOrigins)}${punctuation}`;
}

/**
 * Replaces what a pattern finds outside of URLs, which are masked already
 *
 * @param text text whose URLs are masked
 * @param pattern pattern of the consts, whose first group is a URL and whose second is a key
 * @param replace returns the replacement of a match
 */
function replaceOutsideUrls(text: string, pattern: RegExp, replace: (match: string, key: string) => string): string {
  return text.replaceAll(pattern, (match: string, url: unknown, key: unknown) => url === undefined ? replace(match, typeof key === 'string' ? key : '') : match);
}

/**
 * Masks JSON web tokens, credentials and the values of keys with a secret name
 *
 * @param text raw or masked text
 */
function maskSecrets(text: string): string {
  let masked = replaceOutsideUrls(text, jwtPattern, () => jwtPlaceholder);
  masked = replaceOutsideUrls(masked, credentialsPattern, () => secretPlaceholder);
  for (const pattern of [secretHeaderPattern, secretValuePattern]) {
    masked = replaceOutsideUrls(masked, pattern, (_match, key) => `${key}=${secretPlaceholder}`);
  }

  return masked;
}

/**
 * Replaces runs of characters that look like an identifier or a token
 *
 * @param text text whose URLs are masked
 */
function maskIds(text: string): string {
  // Base64 first, as the slashes in it would split it into runs that are too short
  let masked = replaceOutsideUrls(text, base64Pattern, run => /\+|=$/.test(run) ? idPlaceholder : run);
  masked = replaceOutsideUrls(masked, uuidPattern, () => idPlaceholder);
  masked = replaceOutsideUrls(masked, longRunInTextPattern, run => hasLettersAndDigits(run) ? idPlaceholder : run);
  return replaceOutsideUrls(masked, shortIdPattern, () => idPlaceholder);
}

/**
 * Masks a text once and cuts it to its first line that is not blank
 *
 * @param text raw or masked text
 * @param appOrigins origins of the tested app
 */
function maskOnce(text: string, appOrigins: readonly string[]): string {
  // Secrets first, as a query may swallow the key or the quote that tells where one of them starts
  let masked = maskSecrets(text).replaceAll(/[^\r\n]+/g, line => joinQueries(line));
  masked = masked.replaceAll(urlPattern, url => maskUrlInText(url, appOrigins));
  masked = replaceOutsideUrls(masked, leftoverQueryPattern, query => splitPunctuation(query)[1]);
  masked = maskSecrets(masked);
  masked = replaceOutsideUrls(masked, emailPattern, () => emailPlaceholder);
  masked = maskIds(masked);
  return masked.trim().split(/[\r\n]/, 1).join('').replaceAll(/\s+/g, ' ').trim();
}

/**
 * Reduces a message to its first line, without URL queries, credentials, email addresses and identifiers.
 * Masks the whole text before it cuts anything, so half a secret is never left. It rather masks too much than too little.
 * Never throws, and changes nothing when it masks its own result.
 *
 * @param message raw text of a console message or an error
 * @param appOrigins origins of the tested app, see {@link maskUrl}
 */
export function maskMessage(message: string, appOrigins: readonly string[]): string {
  let masked = maskOnce(message, appOrigins);
  // A placeholder can complete another pattern: `token 1234` becomes `token :id`, which reads as a key with its value
  for (let pass = 1; pass < maxPasses; pass++) {
    const again = maskOnce(masked, appOrigins);
    if (again === masked) {
      break;
    }

    masked = again;
  }

  return masked;
}
