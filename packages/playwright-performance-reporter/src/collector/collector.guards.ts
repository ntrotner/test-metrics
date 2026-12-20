import {
  apiMethods,
} from './collector.consts';

/**
 * Whether a property of the API request context is a method that sends a request
 *
 * @param property property of the API request context
 */
export function isApiMethod(property: string | symbol): property is typeof apiMethods[number] {
  return (apiMethods as readonly unknown[]).includes(property);
}
