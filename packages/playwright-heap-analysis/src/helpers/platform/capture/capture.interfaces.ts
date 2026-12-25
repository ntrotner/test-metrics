import {
  type CDPSession,
} from '@playwright/test';

/**
 * What the capture needs of a CDP session
 */
export type SnapshotSession = Pick<CDPSession, 'send' | 'on' | 'off'>;
