/**
 * Coefficients of the approximation of erf by Abramowitz and Stegun 7.1.26, the one of Lighthouse
 */
export const erfCoefficients = {
  p: 0.327_591_1,
  a1: 0.254_829_592,
  a2: -0.284_496_736,
  a3: 1.421_413_741,
  a4: -1.453_152_027,
  a5: 1.061_405_429,
};

/**
 * Lowest score of a value at or below the p10 control point
 */
export const p10Score = 0.9;

/**
 * Lowest score of a value at or below the median control point
 */
export const medianScore = 0.5;

/**
 * Highest score of a value above the p10 control point, just below `p10Score`
 */
export const belowP10Score = 0.899_999_999_999_99;

/**
 * Highest score of a value above the median control point, just below `medianScore`
 */
export const belowMedianScore = 0.499_999_999_999_99;
