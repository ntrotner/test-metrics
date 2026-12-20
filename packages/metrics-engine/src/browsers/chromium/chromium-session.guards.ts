import type CDP from 'chrome-remote-interface';
import {
  type CdpSessionLike,
} from './chromium-session.interfaces';

/**
 * Whether a value can be used as CDP session, e.g. a Playwright `CDPSession`, whose typings only accept known events
 *
 * @param session any value, e.g. the `CDPSession` Playwright opens
 */
export function isCdpSessionLike(session: unknown): session is CdpSessionLike {
  return typeof session === 'object' && session !== null && 'send' in session && 'on' in session && 'off' in session
    && typeof session.send === 'function' && typeof session.on === 'function' && typeof session.off === 'function';
}

/**
 * Whether the argument of a domain member is an event listener, else it holds the parameters of a command
 *
 * @param argument argument of `client.Domain.member(argument)`
 */
export function isListener(argument: unknown): argument is (parameters: unknown) => void {
  return typeof argument === 'function';
}

/**
 * Whether the argument of a domain member holds the parameters of a command, which are optional
 *
 * @param argument argument of `client.Domain.member(argument)`
 */
export function isParameters(argument: unknown): argument is Record<string, unknown> | undefined {
  return argument === undefined || (typeof argument === 'object' && argument !== null);
}

/**
 * Whether a value can be used like a `chrome-remote-interface` client, which is checked by its raw `send` and `on`
 *
 * @param value proxy of a CDP session
 */
export function isCdpClient(value: unknown): value is CDP.Client {
  return typeof value === 'object' && value !== null && 'send' in value && 'on' in value && typeof value.send === 'function' && typeof value.on === 'function';
}
