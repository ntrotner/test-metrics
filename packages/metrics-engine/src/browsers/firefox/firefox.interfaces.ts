import {
  type BidiConnection,
} from '../../helpers/platform/bidi-connection';

/**
 * Opens a WebDriver BiDi connection to the endpoint, replaced in specs
 */
export type BidiConnector = (endpoint: string) => Promise<BidiConnection>;

/**
 * Where the Firefox client finds the WebDriver BiDi endpoint of a Firefox started by the user
 */
export type FirefoxBidiOptions = {
  /**
   * WebSocket URL of the endpoint, e.g. `ws://127.0.0.1:9222/session`
   */
  endpoint?: string | undefined;

  /**
   * Log file of Firefox, read for the `WebDriver BiDi listening on` line when no endpoint is given
   */
  logPath?: string | undefined;

  /**
   * Opens the connection, a WebSocket by default
   */
  connect?: BidiConnector | undefined;
};

/**
 * Browsing context of WebDriver BiDi as `browsingContext.getTree` and its events describe it, a tab without a parent
 */
export type BidiBrowsingContext = {
  context: string;
  url: string;
  parent?: unknown;
};

/**
 * Result of `browsingContext.getTree`
 */
export type BidiBrowsingContextTree = {
  contexts: unknown[];
};
