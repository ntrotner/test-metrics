/**
 * Metadata key of the CI run a record was measured in, which groups the shards of a run
 */
export const ciRunIdMetadataKey = 'ciRunId';

/**
 * Label of a record without a CI run in the messages of a merge
 */
export const missingCiRunIdLabel = 'none';

/**
 * Prefix of the record of merged shards, the default prefix of the history so pruning counts it
 */
export const mergedRunFilePrefix = 'performance-run';

/**
 * Characters of a CI run id that are replaced in the file name of merged shards, so the id cannot leave the history folder
 */
export const unsafeFileNameCharacters = /[^\w-]/g;

/**
 * Hex digits of the hash of a CI run id in the file name of merged shards, enough to keep ids apart that sanitize alike
 */
export const ciRunIdHashLength = 8;
