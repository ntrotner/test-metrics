/**
 * Step that is currently running
 */
export type RunningStep = {
  titlePath: string[];
  startTime: Date;
  parent?: RunningStep | undefined;
};
