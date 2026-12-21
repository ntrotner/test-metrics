import {
  type SnapshotOptions,
} from '@test-metrics/core';
import {
  nativeChromiumObservers,
} from '../browsers/chromium/observers';
import {
  type Options,
} from './options.interfaces';

/**
 * Snapshots stay off until enabled, and a snapshot may take up to 64 KiB of UTF-8 JSON
 */
export const defaultSnapshotOptions: SnapshotOptions = {
  enabled: false,
  maxBytes: 65_536,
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
