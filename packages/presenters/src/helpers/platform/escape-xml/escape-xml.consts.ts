/**
 * Code points outside the `Char` production of XML 1.0, lone surrogates included
 */
export const invalidXmlCharacters = /[^\t\n\r\u{20}-\u{D7FF}\u{E000}-\u{FFFD}\u{10000}-\u{10FFFF}]/gu;
