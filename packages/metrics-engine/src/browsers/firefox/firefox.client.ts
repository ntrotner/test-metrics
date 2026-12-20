import {
  EvaluateClient,
} from '../evaluate';

/**
 * Firefox client, which only evaluates in the pages that are added, as Firefox has no Chrome DevTools Protocol
 */
export class FirefoxClient extends EvaluateClient {
  constructor() {
    super('firefox');
  }
}
