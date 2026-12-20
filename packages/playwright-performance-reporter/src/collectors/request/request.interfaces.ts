import type {
  APIResponse,
} from '@playwright/test';

/**
 * Optional timing of an API response, available in newer Playwright versions
 */
export type TimedApiResponse = APIResponse & {timing?: () => {startTime: number; requestStart: number; responseStart: number; responseEnd: number}};
