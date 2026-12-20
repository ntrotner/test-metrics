import {
  EvaluateDevelopmentTools,
} from '../evaluate';

/**
 * WebKit client, which only evaluates in the pages that are added, as WebKit has no Chrome DevTools Protocol
 */
export class WebkitDevelopmentTools extends EvaluateDevelopmentTools {
  constructor() {
    super('webkit');
  }
}
