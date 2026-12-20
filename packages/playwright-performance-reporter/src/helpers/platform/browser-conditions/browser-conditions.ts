import {
  type AppliedConditions,
  type SupportedBrowsers,
  resolveConditions,
  supportedBrowsers,
} from '@test-metrics/core';
import {
  type Options,
} from '@test-metrics/metrics-engine';

/**
 * Validated throttling conditions per browser. Only chromium applies them, the other browsers are listed as ignored.
 *
 * @param browsers browser options of the reporter
 */
export function resolveBrowserConditions(browsers: Options['browsers']): {conditions: Partial<Record<SupportedBrowsers, AppliedConditions>>; ignored: SupportedBrowsers[]} {
  const conditions: Partial<Record<SupportedBrowsers, AppliedConditions>> = {};
  const ignored: SupportedBrowsers[] = [];
  for (const browser of supportedBrowsers) {
    const resolved = resolveConditions(browsers[browser]?.conditions);
    if (resolved && browser !== 'chromium') {
      ignored.push(browser);
    } else if (resolved) {
      conditions[browser] = resolved;
    }
  }

  return {conditions, ignored};
}
