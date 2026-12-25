import type {
  Request,
} from '@playwright/test';
import {
  type CleanRunEntry,
} from '../../helpers/performance/clean-run-entry';

/**
 * GET that waits for its response
 */
export type PendingGet = {
  /**
   * The same GETs that waited when it started, without those the page gave up since
   */
  duplicateOf: Set<Request>;
  /**
   * Entry recorded for it, if it is a duplicate
   */
  entry: CleanRunEntry | undefined;
};
