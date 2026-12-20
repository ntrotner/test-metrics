import {
  isResultAccumulator,
  type ResultAccumulator,
} from '@test-metrics/core';

/**
 * Chunks that `withPerformance` attached to a test
 *
 * @param body body of the attachment
 * @returns the chunks, or why the body holds none
 */
export function parseWorkerMeasurements(body: Uint8Array): {chunks: ResultAccumulator[]} | {error: string} {
  let chunks: unknown;
  try {
    chunks = JSON.parse(new TextDecoder().decode(body));
  } catch (error) {
    return {error: String(error)};
  }

  if (!Array.isArray(chunks) || !chunks.every(chunk => isResultAccumulator(chunk))) {
    return {error: 'Not a list of chunks'};
  }

  return {chunks};
}
