import {
  invalidXmlCharacters,
} from './escape-xml.consts';

/**
 * Escape text for XML content, dropping the characters XML 1.0 cannot hold
 *
 * @param text text to escape
 */
export function escapeXml(text: string): string {
  return text
    .replaceAll(invalidXmlCharacters, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll('\'', '&apos;');
}

/**
 * Escape text for an XML attribute; whitespace other than a space is encoded, as attribute value normalization would turn it into spaces
 *
 * @param text text to escape
 */
export function escapeXmlAttribute(text: string): string {
  return escapeXml(text)
    .replaceAll('\n', '&#10;')
    .replaceAll('\r', '&#13;')
    .replaceAll('\t', '&#9;');
}
