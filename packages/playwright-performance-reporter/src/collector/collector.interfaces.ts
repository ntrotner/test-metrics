import type {
  APIResponse,
} from '@playwright/test';

/**
 * Step that is currently running
 */
export type RunningStep = {
  titlePath: string[];
  startTime: Date;
  parent?: RunningStep | undefined;
};

/**
 * Optional timing of an API response, available in newer Playwright versions
 */
export type TimedApiResponse = APIResponse & {timing?: () => {startTime: number; requestStart: number; responseStart: number; responseEnd: number}};
