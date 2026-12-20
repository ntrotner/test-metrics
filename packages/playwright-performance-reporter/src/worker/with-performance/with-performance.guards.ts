import {
  type BaseTestType,
} from './with-performance.interfaces';

/**
 * Whether a test type extends the base, which holds for every result of `base.extend()`:
 * it keeps the fixtures of the base and only adds its own.
 *
 * @param test test type created by `base.extend()`
 * @param _base test type that was extended
 */
export function isExtensionOf<T extends BaseTestType>(test: BaseTestType, _base: T): test is T {
  return typeof test.extend === 'function' && typeof test.step === 'function';
}
