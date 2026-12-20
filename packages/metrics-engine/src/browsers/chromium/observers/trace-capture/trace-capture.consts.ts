/**
 * Trace categories of the DevTools Performance panel, as used by Puppeteer's `page.tracing`
 */
export const defaultTraceCategories = [
  '-*',
  'devtools.timeline',
  'v8.execute',
  'disabled-by-default-devtools.timeline',
  'disabled-by-default-devtools.timeline.frame',
  'toplevel',
  'blink.console',
  'blink.user_timing',
  'latencyInfo',
  'disabled-by-default-devtools.timeline.stack',
  'disabled-by-default-v8.cpu_profiler',
];

/**
 * Category of the screenshot events, which are needed for a filmstrip
 */
export const screenshotTraceCategory = 'disabled-by-default-devtools.screenshot';

/**
 * Milliseconds to wait for Chrome to collect the trace after it was ended, e.g. if the target closed
 */
export const tracingCompleteTimeoutInMilliseconds = 30_000;
