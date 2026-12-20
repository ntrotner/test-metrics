/**
 * Options for the LongAnimationFramesObserver
 */
export type LongAnimationFramesObserverOptions = {
  /**
   * Amount of scripts in `loafTopScripts`, ranked by their duration. Defaults to 5.
   */
  topScripts: number;

  /**
   * Include every frame in `loafFrames`. Defaults to false, as the list can be long.
   */
  includeFrames: boolean;
};
