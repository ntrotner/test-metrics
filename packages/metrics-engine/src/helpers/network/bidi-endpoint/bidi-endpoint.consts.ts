/**
 * Line Firefox logs once its Remote Agent accepts WebDriver BiDi sessions, capturing the WebSocket URL
 */
export const bidiListeningPattern = /WebDriver BiDi listening on (wss?:\/\/\S+)/;

/**
 * URL protocols of a WebDriver BiDi endpoint
 */
export const bidiEndpointProtocols: readonly string[] = ['ws:', 'wss:'];

/**
 * Path of a WebDriver BiDi endpoint on which Firefox accepts `session.new`, which its log leaves out
 */
export const bidiSessionPath = '/session';
