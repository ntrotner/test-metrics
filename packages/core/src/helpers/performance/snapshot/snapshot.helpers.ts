import {
  type Snapshot,
} from '../../../types';

/**
 * Size of a snapshot as it is written: the UTF-8 bytes of its JSON, so a multi-byte character counts more than once
 *
 * @param value snapshot that already passed `isJsonValue`
 */
export function snapshotByteSize(value: Snapshot): number {
  return new TextEncoder().encode(JSON.stringify(value)).byteLength;
}
