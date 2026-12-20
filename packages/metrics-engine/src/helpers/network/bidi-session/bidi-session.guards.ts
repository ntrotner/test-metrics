import {
  type BidiEvaluateException,
  type BidiEvaluateSuccess,
} from './bidi-session.interfaces';

/**
 * Whether the result of `script.evaluate` carries the value its expression returned
 *
 * @param result result of the `script.evaluate` command
 */
export function isBidiEvaluateSuccess(result: unknown): result is BidiEvaluateSuccess {
  return typeof result === 'object' && result !== null && 'type' in result && result.type === 'success'
    && 'result' in result && typeof result.result === 'object' && result.result !== null
    && 'type' in result.result && typeof result.result.type === 'string';
}

/**
 * Whether the result of `script.evaluate` reports an exception thrown in the page
 *
 * @param result result of the `script.evaluate` command
 */
export function isBidiEvaluateException(result: unknown): result is BidiEvaluateException {
  return typeof result === 'object' && result !== null && 'type' in result && result.type === 'exception'
    && 'exceptionDetails' in result && typeof result.exceptionDetails === 'object' && result.exceptionDetails !== null
    && 'text' in result.exceptionDetails && typeof result.exceptionDetails.text === 'string';
}
