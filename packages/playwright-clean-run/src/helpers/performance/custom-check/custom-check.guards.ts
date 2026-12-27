import type {
  Page,
} from '@playwright/test';
import {
  type CustomCheck,
  type FindingFields,
} from './custom-check.interfaces';

/**
 * Whether a value is an object literal or one without a prototype. Others, e.g. a `Map`, would look like an object without checks.
 *
 * @param value option as the user wrote it
 */
export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === null || prototype === Object.prototype;
}

/**
 * Whether a value can be called as a check, whose parameters nobody can tell at runtime
 *
 * @param value value of the option as the user wrote it
 */
export function isCheck(value: unknown): value is CustomCheck['check'] {
  return typeof value === 'function';
}

/**
 * Whether the fields of a finding can be read, none of which is checked yet
 *
 * @param value what a check reported
 */
export function isFindingFields(value: unknown): value is FindingFields {
  return typeof value === 'object' && value !== null;
}

/**
 * Whether a value has the one method of a page that is called here
 *
 * @param value page of a finding
 */
export function isPage(value: unknown): value is Page {
  return typeof value === 'object' && value !== null && 'mainFrame' in value && typeof value.mainFrame === 'function';
}

/**
 * Whether a value is a promise, of whatever library
 *
 * @param value what a check returned
 */
export function isThenable(value: unknown): value is PromiseLike<unknown> {
  return (typeof value === 'object' || typeof value === 'function') && value !== null && 'then' in value && typeof value.then === 'function';
}
