/**
 * Order of the measurements of a chunk, which decides between snapshots of the same time whatever the order of the chunks
 */
export const snapshotPhaseOrder = {start: 0, sampling: 1, stop: 2} as const;
