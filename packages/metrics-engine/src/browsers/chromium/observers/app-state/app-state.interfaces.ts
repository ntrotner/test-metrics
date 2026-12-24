/**
 * Options for the AppStateObserver
 */
export type AppStateObserverOptions = {
  /**
   * JavaScript expression evaluated in the page whose object result is captured, e.g.
   * `window.__store.getState()`. Nothing is captured without it.
   */
  expression?: string | undefined;

  /**
   * Prefix of the output keys. Defaults to `appState`.
   */
  prefix: string;

  /**
   * Most leaf paths kept, in insertion order. Defaults to 200.
   */
  maxPaths: number;

  /**
   * Most path segments, deeper containers are dropped. Defaults to 8.
   */
  maxDepth: number;
};
