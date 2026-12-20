/**
 * Growth of the memory between start and stop, each measured after a garbage collection
 */
export type HeapGrowthResult = {
  /**
   * Bytes of the used JS heap that survived the garbage collection
   */
  heapGrowthBytes: number;
  nodeGrowth: number;
  listenerGrowth: number;

  /**
   * Documents, e.g. of removed iframes that are still referenced
   */
  documentGrowth: number;

  /**
   * Heap growth per second of the test or step
   */
  heapGrowthPerSecond: number;
};
