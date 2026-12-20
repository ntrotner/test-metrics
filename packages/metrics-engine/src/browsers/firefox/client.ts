import {
  EvaluateDevelopmentTools,
} from '../evaluate';

/**
 * Firefox client, which only evaluates in the pages that are added, as Firefox has no Chrome DevTools Protocol
 */
export class FirefoxDevelopmentTools extends EvaluateDevelopmentTools {
  constructor() {
    super('firefox');
  }
}
