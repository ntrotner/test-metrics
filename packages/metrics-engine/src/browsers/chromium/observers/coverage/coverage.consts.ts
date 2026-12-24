import {
  type CoverageObserverOptions,
} from './coverage.interfaces';

/**
 * Options of the CoverageObserver unless set: both sides, function coverage, no garbage collection
 */
export const defaultCoverageObserverOptions: CoverageObserverOptions = {
  triggerGarbageCollectionOnObserve: false,
  js: true,
  css: true,
  detailed: false,
};
