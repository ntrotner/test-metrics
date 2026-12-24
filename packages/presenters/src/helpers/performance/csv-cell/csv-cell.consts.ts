/**
 * Separator between the cells of a row
 */
export const csvDelimiter = ',';

/**
 * Line end of a row, CRLF as RFC 4180 asks
 */
export const csvLineEnd = '\r\n';

/**
 * Quote that wraps a cell, doubled inside it
 */
export const csvQuote = '"';

/**
 * Characters that make a cell need quotes
 */
export const csvCharactersNeedingQuotes = /[",\r\n]/u;
