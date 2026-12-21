import {
  type SnapshotOptions,
  type SnapshotMap,
  type SnapshotRecorder,
} from '@test-metrics/core';

/**
 * Snapshot an observer recorded, before it is checked
 */
export type SnapshotCandidate = {
  name: string;
  value: unknown;
  maxBytes: number;

  /**
   * Target the snapshot belongs to, named in the warning of a dropped snapshot
   */
  target: string;
};

/**
 * Settings of the recorder of one hook call on one target
 */
export type SnapshotRecorderSettings = {
  options: SnapshotOptions;
  target: string;
};

/**
 * Recorder that hands out what it accepted once the hook is done
 */
export type CollectingSnapshotRecorder = SnapshotRecorder & {
  collected(): SnapshotMap | undefined;
};
