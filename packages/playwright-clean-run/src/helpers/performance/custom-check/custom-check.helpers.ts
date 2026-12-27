import {
  inspect,
} from 'node:util';
import type {
  BrowserContext,
  Page,
} from '@playwright/test';
import {
  isCustomKind,
  type CleanRunEntry,
  type CustomKind,
} from '../clean-run-entry';
import {
  maskMessage,
  maskUrl,
  urlPlaceholder,
} from '../mask';
import {
  bareSchemes,
  malformedProblem,
  promiseProblem,
  threwProblem,
  unescapedPattern,
} from './custom-check.consts';
import {
  isCheck,
  isFindingFields,
  isPage,
  isPlainObject,
  isThenable,
} from './custom-check.guards';
import {
  type CleanRunCheck,
  type CustomCheck,
} from './custom-check.interfaces';

/**
 * Line a test fails with because of a broken check. It never quotes what the check threw, returned or reported.
 *
 * @param kind name of the check
 * @param problem fixed text of the consts
 */
function describeProblem(kind: CustomKind, problem: string): string {
  return `The check '${kind}' in \`cleanRunChecks\` ${problem}`;
}

/**
 * Line a test fails with because its check reported something else than a finding
 *
 * @param kind name of the check
 */
export function describeMalformed(kind: CustomKind): string {
  return describeProblem(kind, malformedProblem);
}

/**
 * Checks `cleanRunChecks` at runtime, as a config in JavaScript has no types and a check that cannot run would silently find nothing
 *
 * @param value option as the user wrote it, no checks without one
 * @throws if it is not a plain object of functions with names like `shop:price`
 */
export function parseCustomChecks(value: unknown = {}): CustomCheck[] {
  if (!isPlainObject(value)) {
    throw new TypeError('`cleanRunChecks` has to be an object of check functions named like \'shop:price\'');
  }

  return Object.entries(value).map(([kind, check]) => {
    if (!isCustomKind(kind)) {
      throw new TypeError(`The name ${inspect(kind)} in \`cleanRunChecks\` is not \`namespace:kind\` with lowercase letters, digits and '-' on both sides`);
    }

    if (!isCheck(check)) {
      throw new TypeError(`The check '${kind}' in \`cleanRunChecks\` is not a function`);
    }

    return {kind, check};
  });
}

/**
 * Calls a check for a context. Never throws, as the error could hold a secret and a test could catch it.
 *
 * @param custom check with its kind
 * @param context context it adds its listeners to
 * @param report takes its findings
 * @returns the line the test has to fail with, `undefined` if the check ran
 */
export function runCustomCheck({kind, check}: CustomCheck, context: BrowserContext, report: Parameters<CleanRunCheck>[1]): string | undefined {
  try {
    const result = check(context, report);
    if (!isThenable(result)) {
      return undefined;
    }

    // Handles a rejection, which Node would print with its error otherwise
    void Promise.allSettled([result]);
    return describeProblem(kind, promiseProblem);
  } catch {
    // The line says that it threw, but not what, as the error may hold data of the page
    return describeProblem(kind, threwProblem);
  }
}

/**
 * Masks a URL a check reports, which may be any text
 *
 * @param url raw URL
 * @param origins origins of the tested app
 */
function maskReportedUrl(url: string, origins: readonly string[]): string {
  const masked = maskUrl(url.trim().replaceAll(unescapedPattern, character => encodeURIComponent(character)), origins);
  // Without a slash it is no path or host, but the bare scheme of what only parses as a URL, like `name:rest`
  return masked.includes('/') || bareSchemes.has(masked.slice(0, -1)) ? masked : urlPlaceholder;
}

/**
 * Masked entry of a finding. Reads every field once, so a getter cannot return something else after the check.
 *
 * @param kind name of the check, which the finding has no say in
 * @param finding what the check reported
 * @param originsOf returns the origins of the tested app for the page of the finding
 * @throws if it is not a finding; the error of a getter or of the page may hold a secret
 */
export function customEntry(kind: CustomKind, finding: unknown, originsOf: (page: Page | undefined) => readonly string[]): CleanRunEntry {
  if (!isFindingFields(finding)) {
    throw new TypeError(describeMalformed(kind));
  }

  const {message, url, detail, page} = finding;
  const reportedPage = page ?? undefined;
  if (reportedPage !== undefined && !isPage(reportedPage)) {
    throw new TypeError(describeMalformed(kind));
  }

  const origins = originsOf(reportedPage);
  if (typeof message === 'string' && url === undefined && detail === undefined) {
    return {kind, text: maskMessage(message, origins)};
  }

  if (typeof url === 'string' && message === undefined && (detail === undefined || typeof detail === 'string')) {
    const maskedUrl = maskReportedUrl(url, origins);
    return {kind, text: `${maskedUrl} ${maskMessage(detail ?? '', origins)}`.trimEnd(), url: maskedUrl};
  }

  throw new TypeError(describeMalformed(kind));
}
