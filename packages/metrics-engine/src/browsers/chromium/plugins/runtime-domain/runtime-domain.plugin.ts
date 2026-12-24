import {
  type ChromiumMeasurePlugin,
} from '../../../../types/observers.interfaces';

/**
 * Activates the `Runtime.*` domain in CDP
 *
 * @param developmentTools client for CDP
 */
export const runtimeDomainPlugin: ChromiumMeasurePlugin = async developmentTools => new Promise(resolve => {
  developmentTools.send('Runtime.enable', error => {
    resolve(Boolean(error));
  });
});
