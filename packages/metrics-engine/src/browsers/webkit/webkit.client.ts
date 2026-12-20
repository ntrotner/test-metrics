import {
  EvaluateClient,
} from '../evaluate';

/**
 * WebKit client, which only evaluates in the pages that are added, as WebKit has no Chrome DevTools Protocol
 */
export class WebkitClient extends EvaluateClient {
  constructor() {
    super('webkit');
  }
}
