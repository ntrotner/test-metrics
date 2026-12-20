import {
  type Har,
} from './har.interfaces';

/**
 * Whether parsed json is a HAR file with a list of entries
 *
 * @param value parsed json
 */
export function isHar(value: unknown): value is Har {
  if (typeof value !== 'object' || value === null || !('log' in value)) {
    return false;
  }

  return typeof value.log === 'object' && value.log !== null && 'entries' in value.log && Array.isArray(value.log.entries);
}
