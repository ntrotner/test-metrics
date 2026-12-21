import type CDP from 'chrome-remote-interface';
import {
  type ChromiumMeasurePlugin,
} from '../../../../types/observers.interfaces';
import {
  storeActionsShimSource,
} from './store-actions-script.consts';

const registrations = new WeakMap<CDP.Client, Promise<unknown>>();

/**
 * Registers the store actions shim to run before the scripts of every new document of the client.
 * Observers run their plugins on every hook, so the registration is kept per client: concurrent calls
 * share it, and a failed one is forgotten so that the next hook tries again.
 *
 * @param developmentTools client for CDP
 */
export const storeActionsScriptPlugin: ChromiumMeasurePlugin = async developmentTools => {
  const pending = registrations.get(developmentTools) ?? register(developmentTools);
  registrations.set(developmentTools, pending);

  return pending;
};

/**
 * Enables the page domain and adds the shim as a script of every new document
 *
 * @param developmentTools client for CDP
 */
async function register(developmentTools: CDP.Client): Promise<unknown> {
  try {
    await developmentTools.Page.enable({});
    return await developmentTools.Page.addScriptToEvaluateOnNewDocument({source: storeActionsShimSource});
  } catch (error) {
    registrations.delete(developmentTools);
    throw error;
  }
}
