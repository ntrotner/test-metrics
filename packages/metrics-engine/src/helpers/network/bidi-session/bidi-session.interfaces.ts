/**
 * Result of `script.evaluate` whose expression returned, with the value serialized by BiDi (`script.RemoteValue`)
 */
export type BidiEvaluateSuccess = {
  type: 'success';
  result: {
    type: string;
    value?: unknown;
  };
};

/**
 * Result of `script.evaluate` whose expression threw in the page
 */
export type BidiEvaluateException = {
  type: 'exception';
  exceptionDetails: {
    text: string;
  };
};
