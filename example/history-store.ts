import fs from 'node:fs/promises';
import path from 'node:path';
import type {HistoryStore, Options} from 'playwright-performance-reporter';
import {nativeChromiumObservers, nativePresenters} from 'playwright-performance-reporter';

/**
 * Local working copy of the history, which a CI runner would start without
 */
const historyDir = './performance-history-store';

/**
 * Stands in for the remote location, e.g. a bucket or a git branch, and survives a deleted `historyDir`
 */
const remoteHistoryDir = './performance-history-store-remote';

/**
 * Copies the records between `historyDir` and a folder outside of it.
 * A real store would download and upload them, e.g. with the SDK of a bucket.
 *
 * @param remoteDirectory folder that keeps the records between runs
 */
function fileCopyHistoryStore(remoteDirectory: string): HistoryStore {
  return {
    async pull(directory) {
      await fs.mkdir(directory, {recursive: true});
      // The first run finds the remote folder empty
      await fs.mkdir(remoteDirectory, {recursive: true});
      const entries = await fs.readdir(remoteDirectory, {withFileTypes: true});
      for (const file of entries.filter(entry => entry.isFile())) {
        await fs.copyFile(path.join(remoteDirectory, file.name), path.join(directory, file.name));
      }
    },
    async push({directory, written, deleted}) {
      await fs.mkdir(remoteDirectory, {recursive: true});
      for (const name of written) {
        await fs.copyFile(path.join(directory, name), path.join(remoteDirectory, name));
      }

      // Pruned records the remote never held are ignored
      for (const name of deleted) {
        await fs.rm(path.join(remoteDirectory, name), {force: true});
      }
    },
  };
}

// Shared by the reporter and `withPerformance`, measured inside the worker on Playwright's own CDP session
export const performanceOptions: Options = {
  deleteOnFailure: false,
  mode: 'fixture',
  presenters: [
    new nativePresenters.comparisonPresenter({
      historyDir,
      historyStore: fileCopyHistoryStore(remoteHistoryDir),
      outputDir: './',
      visualReportOutputFile: 'example-history-store-comparison.html',
      jsonReportOutputFile: 'example-history-store-comparison.json',
      // Only the metrics of the observers below, so the second run already compares against the first
      requiredMetrics: ['JSHeapUsedSize'],
      minBaselineRuns: 1,
    }),
  ],
  browsers: {
    chromium: {
      onTest: {
        metrics: [new nativeChromiumObservers.allPerformanceMetrics()],
      },
      onTestStep: {
        metrics: [new nativeChromiumObservers.allPerformanceMetrics()],
      },
    },
  },
};
