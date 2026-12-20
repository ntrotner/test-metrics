/**
 * Escape text for HTML content and attributes
 *
 * @param text text to escape
 */
export function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll('\'', '&#039;');
}

/**
 * Serialize a value for an inline script, with `<` escaped so a string can't close the script, e.g. `</script>`
 *
 * @param value value to serialize as JSON
 */
export function toScriptJson(value: unknown): string {
  return JSON.stringify(value).replaceAll('<', String.raw`\u003c`);
}
