import {
  type HookKind,
} from '../../../reporter/reporter.interfaces';

/**
 * Hooks that may measure concurrently when Playwright calls them one after another, e.g. the ends of nested steps
 */
export const concurrentHookKinds = new Set<HookKind>(['stepBegin', 'stepEnd']);
