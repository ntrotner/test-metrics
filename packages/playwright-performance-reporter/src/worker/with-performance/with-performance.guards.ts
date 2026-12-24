import type {
  TestType,
} from '@playwright/test';
import {
  type BaseTestArgs,
  type BaseTestType,
  type BaseWorkerArgs,
  type PerformanceTestArgs,
} from './with-performance.interfaces';

/**
 * Whether a test type extends the base with the fixtures of `withPerformance`, which holds for every result of
 * its `base.extend()`: it keeps the fixtures of the base and only adds its own.
 *
 * @param test test type created by `base.extend()`
 * @param _base test type that was extended
 */
export function isExtensionOf<TestArgs extends BaseTestArgs, WorkerArgs extends BaseWorkerArgs>(
  test: BaseTestType,
  _base: TestType<TestArgs, WorkerArgs>,
): test is TestType<TestArgs & PerformanceTestArgs, WorkerArgs> {
  return typeof test.extend === 'function' && typeof test.step === 'function';
}
