/**
 * Whole line Firefox logs once its Remote Agent accepts WebDriver BiDi sessions, with the optional timestamp and level
 * of its logger, capturing the WebSocket URL; anchored so that page output quoting the line elsewhere is not taken, and
 * ending in a line break so that a line Firefox is still writing does not yield a shortened URL
 */
export const bidiListeningPattern = /^(?:\d+\tRemoteAgent\tINFO\t)?WebDriver BiDi listening on (wss?:\/\/\S+)\r?\n/m;

/**
 * Host names of a BiDi endpoint read from a log, which only the local machine may serve
 */
export const bidiLoopbackHosts: readonly string[] = ['127.0.0.1', '[::1]', 'localhost'];

/**
 * URL protocols of a WebDriver BiDi endpoint
 */
export const bidiEndpointProtocols: readonly string[] = ['ws:', 'wss:'];

/**
 * Path of a WebDriver BiDi endpoint on which Firefox accepts `session.new`, which its log leaves out
 */
export const bidiSessionPath = '/session';
