/**
 * Minimal shape of a Playwright `CDPSession`
 */
export type CdpSessionLike = {
  send(method: string, parameters?: Record<string, unknown>): Promise<unknown>;
  on(event: string, listener: (parameters: unknown) => void): unknown;
  off(event: string, listener: (parameters: unknown) => void): unknown;
};

/**
 * Callback of a command in the style of `chrome-remote-interface`
 */
export type CommandCallback = (error: boolean, response: unknown) => void;
