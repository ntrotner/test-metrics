import {
  nativeChromiumObservers,
} from '../browsers/chromium/observers';
import {
  defaultSnapshotOptions,
} from '../helpers/performance/snapshot';
import {
  type Options,
} from './options.interfaces';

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
