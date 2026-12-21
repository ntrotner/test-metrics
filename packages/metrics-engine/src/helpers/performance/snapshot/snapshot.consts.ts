/**
 * Deepest nesting of arrays and objects a snapshot may have, so validating a value stays bounded
 */
export const maxSnapshotDepth = 64;

/**
 * Keys a snapshot may not have, as merging an object with them can change a prototype
 */
export const reservedSnapshotKeys = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Largest snapshot by default, 64 KiB of UTF-8 JSON, enough for a store state without bloating the run history
 */
export const defaultSnapshotMaxBytes = 65_536;
