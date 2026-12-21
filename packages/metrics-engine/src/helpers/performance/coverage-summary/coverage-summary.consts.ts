/**
 * URL prefixes of scripts the page did not ship, browser extensions and internal pages, which a summary leaves out
 */
export const skippedScriptUrlPrefixes = ['extension:', 'chrome-extension:', 'about:'] as const;

/**
 * Factor that turns a share of 0 to 1 into a percent
 */
export const percentFactor = 100;

/**
 * Decimals a percent of unused code keeps
 */
export const percentDecimals = 2;

/**
 * Origin of the stylesheets the page shipped, unlike injected, user agent and inspector stylesheets
 */
export const pageStyleSheetOrigin = 'regular';
