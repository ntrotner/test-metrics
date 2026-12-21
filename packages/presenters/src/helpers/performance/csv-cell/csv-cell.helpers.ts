import {
  csvCharactersNeedingQuotes,
  csvDelimiter,
  csvLineEnd,
  csvQuote,
} from './csv-cell.consts';

/**
 * Write text as one CSV cell, quoted by RFC 4180 only where a delimiter, quote or line break needs it
 *
 * @param text content of the cell, unescaped
 */
export function csvCell(text: string): string {
  if (!csvCharactersNeedingQuotes.test(text)) {
    return text;
  }

  return `${csvQuote}${text.replaceAll(csvQuote, csvQuote + csvQuote)}${csvQuote}`;
}

/**
 * Write a number as a CSV cell with `String`, which ignores the locale; a value without a finite number leaves the cell empty
 *
 * @param value number in the metric's native unit
 */
export function csvNumber(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) {
    return '';
  }

  return String(value);
}

/**
 * Write one CSV row: every cell quoted where it needs it, joined by commas and ended by CRLF
 *
 * @param cells texts of the row's cells, numbers already written by `csvNumber`
 */
export function csvRow(cells: readonly string[]): string {
  return cells.map(cell => csvCell(cell)).join(csvDelimiter) + csvLineEnd;
}
