import {
  type SnapshotOptions,
} from '@test-metrics/core';

/**
 * Largest snapshot by default, 64 KiB of UTF-8 JSON, enough for a store state without bloating the run history
 */
const defaultSnapshotMaxBytes = 65_536;

/**
 * Snapshots stay off until enabled, as app state may hold secrets
 */
export const defaultSnapshotOptions: SnapshotOptions = {
  enabled: false,
  maxBytes: defaultSnapshotMaxBytes,
};
