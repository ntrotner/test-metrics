/**
 * Kind of an event in the ordered event log of a measurement window
 */
export type EventLogKind = 'console' | 'error' | 'navigation' | 'request';

/**
 * Normalised event of the log, without timestamps or ids, so equal sequences compare equal across runs
 */
export type EventLogEntry = {
  kind: EventLogKind;
  text: string;
};

/**
 * Replacement applied to the text of every entry before it is truncated and hashed, e.g. to remove volatile ids
 */
export type EventLogRule = {
  /**
   * A string matches literally, a RegExp as written; both replace every match
   */
  pattern: string | RegExp;
  replacement: string;
};

/**
 * Rule with a global RegExp, compiled once
 */
export type CompiledEventLogRule = {
  pattern: RegExp;
  replacement: string;
};

/**
 * Raw fields of an event that an entry is built from, one shape per kind
 */
export type EventLogEntryInput =
  | {
    kind: 'console';

    /**
     * Console API type, e.g. `log`, `error`, `warning`
     */
    type: string;
    args: string[];
  }
  | {
    kind: 'error';

    /**
     * `exception.description` of the exception, usually with the stack
     */
    description?: string | undefined;

    /**
     * `exceptionDetails.text`, often just `Uncaught`
     */
    text: string;
  }
  | {
    kind: 'navigation';
    url: string;
  }
  | {
    kind: 'request';
    method: string;
    url: string;
  };
