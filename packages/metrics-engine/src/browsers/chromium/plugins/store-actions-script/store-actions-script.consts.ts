import {
  maxTypeLength,
} from '../../../../helpers/performance/store-actions-summary';

/**
 * The page global holding the recorded actions and the counters of the shim
 */
export const storeActionsStateKey = '__performanceReporterStoreActions';

/**
 * Most characters of one normalised payload; a longer payload is cut and counted as truncated
 */
export const maxPayloadLength = 2000;

/**
 * Most nesting levels of a payload that are normalised; deeper values become `[MaxDepth]`
 */
export const maxPayloadDepth = 8;

/**
 * Most actions the page keeps between two reads; later ones are only counted as overflow
 */
export const maxBufferedActions = 1000;

/**
 * Page script that stands in for the Redux DevTools extension, so a store that connects to
 * `window.__REDUX_DEVTOOLS_EXTENSION__` at bootstrap reports its actions to the page buffer.
 *
 * It is idempotent: evaluated again into the same document, it keeps the buffer. An extension that is
 * already present is kept and flagged as `foreign`. The state a store sends is never read, and a payload
 * is only kept as normalised JSON with sorted keys, cut at `maxPayloadLength`, and a type is cut at `maxTypeLength`; `send` never throws into the app.
 */
export const storeActionsShimSource = `
(() => {
  const KEY = '${storeActionsStateKey}';
  if (window[KEY]) return;

  const buffer = {actions: [], overflow: 0, truncated: 0, failed: 0, foreign: false};
  window[KEY] = buffer;

  const normalise = (value, depth, ancestors, budget) => {
    if (budget.remaining <= 0) {
      budget.cut = true;
      return '[Truncated]';
    }

    budget.remaining--;
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
    if (typeof value === 'number') return Number.isFinite(value) ? value : String(value);
    if (typeof value === 'bigint') return String(value);
    if (typeof value === 'function') return '[Function]';
    if (typeof value !== 'object') return undefined;
    if (ancestors.includes(value)) return '[Circular]';
    if (depth >= ${maxPayloadDepth}) return '[MaxDepth]';

    ancestors.push(value);
    let result;
    if (Array.isArray(value)) {
      result = [];
      for (let index = 0; index < value.length && !budget.cut; index++) {
        const entry = read(value, index, budget);
        result.push(entry === undefined ? null : normalise(entry, depth + 1, ancestors, budget));
      }
    } else {
      result = {};
      for (const key of Object.keys(value).sort()) {
        if (budget.cut) break;
        budget.remaining -= key.length;
        const entry = normalise(read(value, key, budget), depth + 1, ancestors, budget);
        if (entry !== undefined) result[key] = entry;
      }
    }

    ancestors.pop();
    return result;
  };

  const read = (target, key, budget) => {
    try {
      return target[key];
    } catch {
      budget.failed = true;
      return '[Unreadable]';
    }
  };

  const serialise = (action, budget) => {
    const rest = {};
    for (const key of Object.keys(action)) {
      if (key !== 'type') rest[key] = read(action, key, budget);
    }

    if (Object.keys(rest).length === 0) return undefined;
    const payload = JSON.stringify(normalise(rest, 0, [], budget));
    if (payload.length <= ${maxPayloadLength}) return payload;
    budget.cut = true;
    return payload.slice(0, ${maxPayloadLength});
  };

  const record = action => {
    try {
      const type = typeof action === 'string' ? action : action?.type;
      if (typeof type !== 'string') return;
      if (buffer.actions.length >= ${maxBufferedActions}) {
        buffer.overflow++;
        return;
      }

      const budget = {remaining: ${maxPayloadLength}, cut: false, failed: false};
      const payload = typeof action === 'string' ? undefined : serialise(action, budget);
      if (budget.cut || type.length > ${maxTypeLength}) buffer.truncated++;
      if (budget.failed) buffer.failed++;
      const cutType = type.slice(0, ${maxTypeLength});
      buffer.actions.push(payload === undefined ? {type: cutType} : {type: cutType, payload});
    } catch {
      buffer.failed++;
    }
  };

  const ignore = () => {};
  const connect = () => ({
    init: ignore,
    send: action => record(action),
    subscribe: () => ignore,
    unsubscribe: ignore,
    error: ignore,
  });

  const compose = (...functions) => functions.reduce(
    (outer, inner) => (...parameters) => outer(inner(...parameters)),
    value => value,
  );

  if (window.__REDUX_DEVTOOLS_EXTENSION__) {
    buffer.foreign = true;
  } else {
    const extension = () => next => next;
    extension.connect = connect;
    extension.send = action => record(action);
    extension.disconnect = ignore;
    window.__REDUX_DEVTOOLS_EXTENSION__ = extension;
  }

  if (!window.__REDUX_DEVTOOLS_EXTENSION_COMPOSE__) {
    window.__REDUX_DEVTOOLS_EXTENSION_COMPOSE__ = (...parameters) => (
      parameters.length > 0 && typeof parameters[0] !== 'function' ? compose : compose(...parameters)
    );
  }
})();
`;
