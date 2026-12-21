/**
 * A string metric whose value is an ordered sequence, compared between runs as a signature
 */
export type SignatureMetric = {
  /**
   * Name of the metric that holds the digest over the payloads of the same sequence, if any
   */
  digest?: string | undefined;
};
