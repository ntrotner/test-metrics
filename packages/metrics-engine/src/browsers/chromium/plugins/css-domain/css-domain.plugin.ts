import {
  type ChromiumMeasurePlugin,
} from '../../../../types/observers.interfaces';

/**
 * Activates the `CSS.*` domain in CDP, after the `DOM.*` domain it depends on;
 * resolves true if either fails, and skips `CSS.enable` when `DOM.enable` failed
 *
 * @param developmentTools client for CDP
 */
export const cssDomainPlugin: ChromiumMeasurePlugin = async developmentTools => {
  const enable = async (command: 'DOM.enable' | 'CSS.enable'): Promise<boolean> => new Promise(resolve => {
    developmentTools.send(command, error => {
      resolve(Boolean(error));
    });
  });

  if (await enable('DOM.enable')) {
    return true;
  }

  return enable('CSS.enable');
};
