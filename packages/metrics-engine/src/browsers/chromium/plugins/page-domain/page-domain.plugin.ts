import {
  type ChromiumMeasurePlugin,
} from '../../../../types/observers.interfaces';

/**
 * Activates the `Page.*` domain in CDP
 *
 * @param developmentTools client for CDP
 */
export const pageDomainPlugin: ChromiumMeasurePlugin = async developmentTools => new Promise(resolve => {
  developmentTools.send('Page.enable', error => {
    resolve(Boolean(error));
  });
});
