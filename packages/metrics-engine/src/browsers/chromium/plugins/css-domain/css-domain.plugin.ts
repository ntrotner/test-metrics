import type CDP from 'chrome-remote-interface';
import {
  type ChromiumMeasurePlugin,
} from '../../../../types/observers.interfaces';

const sendCommand = async (developmentTools: CDP.Client, command: 'DOM.enable' | 'CSS.enable'): Promise<boolean> => new Promise(resolve => {
  developmentTools.send(command, error => {
    resolve(Boolean(error));
  });
});

/**
 * Activates the `CSS.*` domain in CDP, after the `DOM.*` domain it depends on;
 * resolves true if either fails, and skips `CSS.enable` when `DOM.enable` failed
 *
 * @param developmentTools client for CDP
 */
export const cssDomainPlugin: ChromiumMeasurePlugin = async developmentTools => {
  if (await sendCommand(developmentTools, 'DOM.enable')) {
    return true;
  }

  return sendCommand(developmentTools, 'CSS.enable');
};
