/**
 * Most added or removed entries a signature diff lists, so a report stays readable for long sequences
 */
export const maxListedEntries = 20;

/**
 * Label of a signature metric in the reports, by the metric of its sequence
 */
export const signatureLabels: ReadonlyMap<string, string> = new Map([
  ['storeActions:sequence', 'Store actions'],
]);
