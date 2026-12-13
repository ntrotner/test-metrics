import {test as base} from '@playwright/test';
import {withPerformance} from 'playwright-performance-reporter/worker';
import {performanceOptions} from '../performance-options.budget-failure';

export const test = withPerformance(base, performanceOptions);
export {expect} from '@playwright/test';
