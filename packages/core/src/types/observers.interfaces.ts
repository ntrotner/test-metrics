import {
  type MeasurePlugin,
  type OnSamplingMeasure,
  type OnStartMeasure,
  type OnStopMeasure,
} from '.';

/**
 * Options for garbage collector observer
 */
export type GarbageCollectorObserverOptions = {
  triggerGarbageCollectionOnObserve: boolean;
};

/**
 * Aggregated options for all observers
 */
export type ObserverOptions = GarbageCollectorObserverOptions;

/**
 * Common interface to define procedures to observe metrics
 */
export type MetricObserver<T> = {
  name: string;

  /**
   * What the observer needs: `cdp` observers use the Chrome DevTools Protocol, `evaluate` observers only send
   * `Runtime.evaluate`, so they also run in browsers without it, `playwright` observers read what `withPerformance`
   * recorded with Playwright, e.g. requests, and only run in the fixture mode, `bidi-network` observers also run on the
   * network events of WebDriver BiDi, translated to CDP. Defaults to `['cdp']`.
   */
  capabilities?: readonly ObserverCapability[];
  plugins: Array<MeasurePlugin<T>>;
  onStart: OnStartMeasure<T>;
  onSampling: OnSamplingMeasure<T>;
  onStop: OnStopMeasure<T>;
};

/**
 * What an observer needs: the Chrome DevTools Protocol, only `Runtime.evaluate` in the page, the recordings of
 * Playwright in the fixture mode, or the network events of WebDriver BiDi
 */
export type ObserverCapability = 'cdp' | 'playwright' | 'evaluate' | 'bidi-network';

/**
 * Define which metric should regularly be requested
 */
export type MetricSampling<T> = {
  samplingTimeoutInMilliseconds: number;
  metric: MetricObserver<T>;
};
