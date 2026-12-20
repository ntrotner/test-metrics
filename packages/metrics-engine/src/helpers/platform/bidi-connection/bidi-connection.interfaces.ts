/**
 * Command a BiDi connection still waits for the response of
 */
export type PendingBidiCommand = {
  method: string;
  timer: NodeJS.Timeout;
  resolve: (result: unknown) => void;
  reject: (error: Error) => void;
};

/**
 * Response of the browser to a command that succeeded
 */
export type BidiSuccess = {
  type: 'success';
  id: number;
  result: unknown;
};

/**
 * Response of the browser to a command that failed, without an id when the browser could not read the command
 */
export type BidiError = {
  type: 'error';
  // eslint-disable-next-line @typescript-eslint/no-restricted-types -- BiDi sends null for a command it could not read
  id: number | null;
  error: string;
  message: string;
};

/**
 * Event the browser sends for a subscribed method
 */
export type BidiEvent = {
  type: 'event';
  method: string;
  params: unknown;
};

/**
 * Receives the params of an event, still `unknown` until a guard narrows them
 */
export type BidiEventListener = (parameters: unknown) => void;
