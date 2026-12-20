/**
 * Events of WebDriver BiDi that keep the tabs of the Firefox client up to date
 */
export const bidiBrowsingContextEvents = {
  created: 'browsingContext.contextCreated',
  destroyed: 'browsingContext.contextDestroyed',
  navigated: 'browsingContext.navigationStarted',
} as const;

/**
 * Warning logged once per client when Firefox cannot be measured over WebDriver BiDi
 */
export const bidiFallbackWarning = 'Firefox is measured via page.evaluate, as WebDriver BiDi is not available';
