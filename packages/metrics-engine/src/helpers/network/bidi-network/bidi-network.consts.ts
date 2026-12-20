import type Protocol from 'devtools-protocol/types/protocol';
import {
  type BidiNetworkState,
} from './bidi-network.interfaces';

/**
 * State before the first BiDi network event of a session
 */
export const emptyBidiNetworkState: BidiNetworkState = {redirects: new Map(), documents: new Map()};

/**
 * CDP resource type per `destination` of a BiDi request, taken from the Fetch standard
 */
export const resourceTypesByDestination: ReadonlyMap<string, Protocol.Network.ResourceType> = new Map<string, Protocol.Network.ResourceType>([
  ['document', 'Document'],
  ['iframe', 'Document'],
  ['frame', 'Document'],
  ['script', 'Script'],
  ['worker', 'Script'],
  ['sharedworker', 'Script'],
  ['serviceworker', 'Script'],
  ['style', 'Stylesheet'],
  ['image', 'Image'],
  ['font', 'Font'],
  ['audio', 'Media'],
  ['video', 'Media'],
  ['track', 'Media'],
  ['manifest', 'Manifest'],
]);

/**
 * CDP resource type per `initiatorType` of a BiDi request without destination, e.g. `fetch()`
 */
export const resourceTypesByInitiator: ReadonlyMap<string, Protocol.Network.ResourceType> = new Map<string, Protocol.Network.ResourceType>([
  ['fetch', 'Fetch'],
  ['xmlhttprequest', 'XHR'],
  ['beacon', 'Ping'],
]);

/**
 * Statuses of a response that the browser follows to the url of its `location` header
 */
export const redirectStatuses: ReadonlySet<number> = new Set([301, 302, 303, 307, 308]);

/**
 * Priority of a request, which BiDi does not report
 */
export const defaultRequestPriority: Protocol.Network.ResourcePriority = 'Medium';

/**
 * Referrer policy of a request, the browser default, which BiDi does not report
 */
export const defaultReferrerPolicy: Protocol.Network.Request['referrerPolicy'] = 'strict-origin-when-cross-origin';
