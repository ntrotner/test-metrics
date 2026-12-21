import {
  type RecordedStoreAction,
} from '../../../../helpers/performance/store-actions-summary';
import {
  type StoreActionsSnapshot,
} from './store-actions.interfaces';

/**
 * Whether the page buffer has the shape the shim writes, as the page can overwrite it
 *
 * @param value result of reading the buffer in the page
 */
export function isStoreActionsSnapshot(value: unknown): value is StoreActionsSnapshot {
  return typeof value === 'object' && value !== null
    && 'actions' in value && Array.isArray(value.actions) && value.actions.every(action => isRecordedStoreAction(action))
    && 'overflow' in value && typeof value.overflow === 'number'
    && 'truncated' in value && typeof value.truncated === 'number'
    && 'failed' in value && typeof value.failed === 'number'
    && 'foreign' in value && typeof value.foreign === 'boolean';
}

/**
 * Whether a buffered action has a string type and, if any, a string payload
 *
 * @param value one entry of the buffered actions
 */
function isRecordedStoreAction(value: unknown): value is RecordedStoreAction {
  return typeof value === 'object' && value !== null
    && 'type' in value && typeof value.type === 'string'
    && (!('payload' in value) || value.payload === undefined || typeof value.payload === 'string');
}
