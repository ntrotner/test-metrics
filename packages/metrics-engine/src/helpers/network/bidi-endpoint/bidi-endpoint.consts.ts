/**
 * Line Firefox logs once its Remote Agent accepts WebDriver BiDi sessions, capturing the WebSocket URL
 */
export const bidiListeningPattern = /WebDriver BiDi listening on (wss?:\/\/\S+)/;

/**
 * URL protocols of a WebDriver BiDi endpoint
 */
export const bidiEndpointProtocols: readonly string[] = ['ws:', 'wss:'];
