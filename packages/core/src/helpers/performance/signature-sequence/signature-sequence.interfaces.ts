/**
 * A string metric whose value is an ordered sequence, compared between runs as a signature
 */
export type SignatureMetric = {
  /**
   * Name of the metric that holds the digest over the payloads of the same sequence, if any
   */
  digest?: string | undefined;

  /**
   * Name of the metric that holds the path of the JSON file with the entries, if any. The value of the signature metric
   * is then only a hash of the sequence.
   */
  file?: string | undefined;
};
