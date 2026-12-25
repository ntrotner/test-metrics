/**
 * Characters of the hash that keeps tests with the same file name apart
 */
export const hashLength = 12;

/**
 * Characters of the title and of the project in a file name, which file systems limit to 255 bytes
 */
export const maxTitleLength = 60;
export const maxProjectLength = 30;

/**
 * Version of the file format; a file of another one is an error, not an empty baseline
 */
export const baselineVersion = 1;

/**
 * Indentation of the file, which people review
 */
export const jsonIndentation = 2;
