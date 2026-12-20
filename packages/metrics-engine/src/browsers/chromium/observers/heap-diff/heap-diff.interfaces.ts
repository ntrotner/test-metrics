/**
 * Options for the HeapDiffObserver
 */
export type HeapDiffObserverOptions = {
  /**
   * Amount of classes in `heapDiffTopClasses`. Defaults to 20.
   */
  topClasses: number;

  /**
   * Write the snapshot of the stop into `outputDir`, e.g. to inspect retainers in DevTools. Defaults to false.
   */
  writeSnapshots: boolean;

  /**
   * Folder of the snapshots. Defaults to `./heap`.
   */
  outputDir: string;
};
