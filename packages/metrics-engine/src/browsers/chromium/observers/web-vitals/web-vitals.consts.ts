/**
 * Web Vitals, all finite numbers
 */
export const webVitalMetrics = ['largestContentfulPaint', 'firstContentfulPaint', 'cumulativeLayoutShift', 'interactionToNextPaint'];

/**
 * Numbers of the attribution
 */
export const attributionNumberMetrics = ['lcpRenderDelay', 'lcpSize', 'clsLargestShiftValue', 'inpInputDelay', 'inpProcessingDuration', 'inpPresentationDelay'];

/**
 * Strings of the attribution, e.g. the selector of an element
 */
export const attributionStringMetrics = ['lcpElement', 'lcpUrl', 'clsLargestShiftSource', 'inpTarget', 'inpEventType'];
