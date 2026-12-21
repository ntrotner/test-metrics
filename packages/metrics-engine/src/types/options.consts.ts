import {
  type SnapshotOptions,
} from '@test-metrics/core';
import {
  nativeChromiumObservers,
} from '../browsers/chromium/observers';
import {
  defaultSnapshotMaxBytes,
} from '../helpers/performance/snapshot';
import {
  type Options,
} from './options.interfaces';

/**
 * Snapshots stay off until enabled, as app state may hold secrets
 */
export const defaultSnapshotOptions: SnapshotOptions = {
  enabled: false,
  maxBytes: defaultSnapshotMaxBytes,
};

export const defaultOptions: Options = {
  deleteOnFailure: false,
  browsers: {
    chromium: {
      onTest: {
        metrics: [new nativeChromiumObservers.allPerformanceMetrics()],
      },
      sampling: {
        metrics: [
          {
            samplingTimeoutInMilliseconds: 1000,
            metric: new nativeChromiumObservers.usedJsHeapSize(),
          },
        ],
      },
    },
  },
  snapshots: defaultSnapshotOptions,
};
