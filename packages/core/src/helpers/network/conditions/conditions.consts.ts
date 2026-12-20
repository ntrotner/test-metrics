import {
  type NetworkPresetName,
  type NetworkProfile,
} from '../../../types';

/**
 * Network profiles of Chrome DevTools and Lighthouse
 * - slow-3g, fast-3g, fast-4g: presets of the DevTools network panel
 * - slow-4g: applied throttling of Lighthouse for mobile
 */
export const networkPresets: Record<Exclude<NetworkPresetName, 'offline'>, NetworkProfile> = {
  'slow-3g': {latencyInMilliseconds: 2000, downloadKilobitsPerSecond: 400, uploadKilobitsPerSecond: 400},
  'fast-3g': {latencyInMilliseconds: 562.5, downloadKilobitsPerSecond: 1440, uploadKilobitsPerSecond: 675},
  'slow-4g': {latencyInMilliseconds: 562.5, downloadKilobitsPerSecond: 1474.56, uploadKilobitsPerSecond: 675},
  'fast-4g': {latencyInMilliseconds: 165, downloadKilobitsPerSecond: 8100, uploadKilobitsPerSecond: 1350},
};

/**
 * Description of a run without throttling
 */
export const unthrottledDescription = 'unthrottled';
