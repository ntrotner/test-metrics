import {
  type BidiError,
  type BidiEvent,
  type BidiSuccess,
} from './bidi-connection.interfaces';

/**
 * Whether a parsed message is the response to a command that succeeded
 *
 * @param message parsed frame of the WebSocket
 */
export function isBidiSuccess(message: unknown): message is BidiSuccess {
  return typeof message === 'object' && message !== null && 'type' in message && message.type === 'success'
    && 'id' in message && typeof message.id === 'number' && 'result' in message;
}

/**
 * Whether a parsed message is the response to a command that failed
 *
 * @param message parsed frame of the WebSocket
 */
export function isBidiError(message: unknown): message is BidiError {
  return typeof message === 'object' && message !== null && 'type' in message && message.type === 'error'
    && 'id' in message && (typeof message.id === 'number' || message.id === null)
    && 'error' in message && typeof message.error === 'string' && 'message' in message && typeof message.message === 'string';
}

/**
 * Whether a parsed message is an event of a subscribed method
 *
 * @param message parsed frame of the WebSocket
 */
export function isBidiEvent(message: unknown): message is BidiEvent {
  return typeof message === 'object' && message !== null && 'type' in message && message.type === 'event'
    && 'method' in message && typeof message.method === 'string' && 'params' in message;
}
